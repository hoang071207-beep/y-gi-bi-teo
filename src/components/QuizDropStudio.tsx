import React, { useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  Play,
  Save,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  SAMPLE_BOTTOM_KEY_TEXT,
  SAMPLE_PASTE_TEXT,
} from '../data/seedData';
import type {
  OptionLabel,
  QuizPack,
  QuizQuestion,
  Subject,
} from '../types/study';
import {
  countMissingAnswers,
  isQuestionMissingAnswer,
  mergeAnswerKeyIntoQuestions,
  parseAnswerKeyText,
  type AnswerKeyEntry,
} from '../utils/answerKeyMerge';
import { extractColoredMcqAnswersFromDocx } from '../utils/docxColorHelper';
import { preprocessDocxHtml } from '../utils/docxHelper';
import { buildAiRequestHeaders } from '../utils/aiKeyStorage';
import { parseQuizText } from '../utils/quizParser';
import { shuffleQuizQuestions } from '../utils/quizScoring';
import { MathText } from './MathText';
import { PassageCard } from './PassageCard';

const GENERIC_QUIZ_TITLE = 'Đề ôn tập mới';

interface QuizDropStudioProps {
  onSaveAndStartQuiz: (pack: QuizPack, startImmediately: boolean) => void;
}

export const QuizDropStudio: React.FC<QuizDropStudioProps> = ({
  onSaveAndStartQuiz,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const answerKeyInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [quizTitle, setQuizTitle] = useState(GENERIC_QUIZ_TITLE);
  const [durationDraft, setDurationDraft] = useState('15');
  const [subject, setSubject] = useState<Subject>('Sinh học');
  const [durationMinutes, setDurationMinutes] = useState(15);
  const syncDuration = (mins: number) => {
    const clamped = Math.max(1, Math.min(180, mins));
    setDurationMinutes(clamped);
    setDurationDraft(String(clamped));
  };
  const [shuffleQuestions, setShuffleQuestions] = useState(false);
  const [shuffleOptions, setShuffleOptions] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isDraggingAnswerKey, setIsDraggingAnswerKey] = useState(false);
  const [uploadedFileInfo, setUploadedFileInfo] = useState<{
    name: string;
    mimeType: string;
    base64?: string;
    isBinary: boolean;
  } | null>(null);
  const [answerKeyFileName, setAnswerKeyFileName] = useState<string | null>(null);
  const [pendingAnswerKey, setPendingAnswerKey] = useState<AnswerKeyEntry[]>([]);
  const [isParsingAnswerKey, setIsParsingAnswerKey] = useState(false);

  const [parsedQuestions, setParsedQuestions] = useState<QuizQuestion[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isParsingAi, setIsParsingAi] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const compressImageToBase64 = (file: File): Promise<{ base64: string; mimeType: string }> =>
    new Promise((resolve, reject) => {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        const maxDim = 2200;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Không thể xử lý ảnh trên trình duyệt này.'));
          return;
        }
        // Fill white background so transparent PNGs never convert to solid black in JPEG
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
        const commaIndex = dataUrl.indexOf(',');
        resolve({
          base64: commaIndex >= 0 ? dataUrl.slice(commaIndex + 1) : dataUrl,
          mimeType: 'image/jpeg',
        });
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Không thể đọc tệp ảnh đã chọn.'));
      };
      img.src = objectUrl;
    });

  const readFileToBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result ?? '');
        const commaIndex = result.indexOf(',');
        resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
      };
      reader.onerror = () => reject(new Error('Không thể đọc tệp đã chọn.'));
      reader.readAsDataURL(file);
    });

  const handleAiParse = async (params?: {
    textOverride?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
    titleOverride?: string;
  }) => {
    setErrorMsg(null);
    setStatusMessage(null);

    const effectiveTitle = params?.titleOverride ?? quizTitle;
    const textInput = (params?.textOverride ?? rawText).trim();
    const binaryInput = params?.fileBase64 ?? uploadedFileInfo?.base64;

    // For long or clearly structured plain text (e.g. 50-151 questions with * / ✅ / A-D),
    // local deterministic parsing is 100% lossless and avoids LLM maxOutputTokens truncation!
    let preflightOffline: ReturnType<typeof parseQuizText> | null = null;
    if (textInput && !binaryInput) {
      preflightOffline = parseQuizText(textInput, effectiveTitle);
      const offlineCount = preflightOffline.questions.length;
      const offlineMissing = countMissingAnswers(preflightOffline.questions);
      const isCleanCompleteLongQuiz =
        textInput.length > 7500 &&
        offlineCount >= 10 &&
        offlineMissing === 0 &&
        preflightOffline.warnings.length <= Math.floor(offlineCount * 0.15);

      if (isCleanCompleteLongQuiz) {
        const applied =
          pendingAnswerKey.length > 0
            ? mergeAnswerKeyIntoQuestions(preflightOffline.questions, pendingAnswerKey)
            : { questions: preflightOffline.questions, matchedCount: 0 };
        setParsedQuestions(applied.questions);
        setWarnings(preflightOffline.warnings);
        setSubject(preflightOffline.subject);
        if (preflightOffline.title) setQuizTitle(preflightOffline.title);
        syncDuration(Math.max(5, Math.min(120, applied.questions.length * 2)));
        const missingNow = countMissingAnswers(applied.questions);
        setStatusMessage(
          missingNow > 0
            ? `Đã trích xuất trọn vẹn ${applied.questions.length} câu hỏi (${missingNow} câu chưa có đáp án — bạn có thể thả tệp đáp án ở ô bên cạnh).`
            : `Đề văn bản dài có định dạng chuẩn — đã trích xuất trực tiếp trọn vẹn ${applied.questions.length}/${applied.questions.length} câu kèm đáp án (không bị AI cắt bớt)!`
        );
        return;
      }
    }

    setIsParsingAi(true);
    try {
      const response = await fetch('/api/parse-quiz', {
        method: 'POST',
        headers: buildAiRequestHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          text: textInput,
          fileBase64: binaryInput,
          mimeType: params?.mimeType ?? uploadedFileInfo?.mimeType,
          fileName: params?.fileName ?? uploadedFileInfo?.name,
          titleHint: effectiveTitle === GENERIC_QUIZ_TITLE ? '' : effectiveTitle,
        }),
      });
      const rawBody = await response.text();
      let data: {
        error?: string;
        title?: string;
        subject?: Subject;
        questions?: QuizQuestion[];
      } = {};
      try {
        data = rawBody ? (JSON.parse(rawBody) as typeof data) : {};
      } catch {
        // Non-JSON response (e.g. 413 Payload Too Large or 502 HTML from proxy)
      }

      if (!response.ok) {
        if (response.status === 413) {
          setErrorMsg(
            'Tệp quá nặng (vượt giới hạn 4.5MB của máy chủ). Hãy nén nhỏ PDF hoặc chụp ảnh rõ từng trang rồi thử lại.'
          );
          return;
        }
        // Auto-rescue with Offline parser when text is available
        const fallbackText = (params?.textOverride ?? rawText).trim();
        if (fallbackText && !(params?.fileBase64 ?? uploadedFileInfo?.base64)) {
          const offline = parseQuizText(fallbackText, effectiveTitle);
          if (offline.questions.length > 0) {
            const applied =
              pendingAnswerKey.length > 0
                ? mergeAnswerKeyIntoQuestions(offline.questions, pendingAnswerKey)
                : { questions: offline.questions, matchedCount: 0 };
            setParsedQuestions(applied.questions);
            setWarnings(offline.warnings);
            setSubject(offline.subject);
            if (offline.title) setQuizTitle(offline.title);
            syncDuration(Math.max(5, Math.min(120, applied.questions.length * 2)));
            setStatusMessage(
              `AI đang bận — đã tự động cứu bằng Phân tích nhanh (Offline) được ${applied.questions.length} câu hỏi!`
            );
            return;
          }
        }
        setErrorMsg(
          data.error ||
            `Máy chủ AI phản hồi lỗi (${response.status}). Bạn vẫn có thể dán văn bản hoặc dùng tệp .docx/.txt với nút "Phân tích nhanh (Offline)".`
        );
        return;
      }
      if (!data.questions || data.questions.length === 0) {
        if (preflightOffline && preflightOffline.questions.length > 0) {
          const applied =
            pendingAnswerKey.length > 0
              ? mergeAnswerKeyIntoQuestions(preflightOffline.questions, pendingAnswerKey)
              : { questions: preflightOffline.questions, matchedCount: 0 };
          setParsedQuestions(applied.questions);
          setSubject(preflightOffline.subject);
          if (preflightOffline.title) setQuizTitle(preflightOffline.title);
          setWarnings(preflightOffline.warnings);
          syncDuration(Math.max(5, Math.min(120, applied.questions.length * 2)));
          setStatusMessage(
            `Đã dùng bộ đọc trực tiếp trích xuất trọn vẹn ${applied.questions.length} câu hỏi!`
          );
          return;
        }
        setErrorMsg('AI chưa tìm thấy câu hỏi nào trong tài liệu này.');
        return;
      }

      // Guard against LLM truncating a long pasted text when Offline already parsed far more questions cleanly
      const useOfflineInstead =
        Boolean(preflightOffline) &&
        !binaryInput &&
        (preflightOffline?.questions.length ?? 0) >= Math.max(5, data.questions.length * 1.4) &&
        (preflightOffline?.warnings.length ?? 999) === 0;

      const baseQuestions = useOfflineInstead
        ? preflightOffline!.questions
        : data.questions;
      const applied =
        pendingAnswerKey.length > 0
          ? mergeAnswerKeyIntoQuestions(baseQuestions, pendingAnswerKey)
          : { questions: baseQuestions, matchedCount: 0 };
      setQuizTitle(
        (useOfflineInstead ? preflightOffline?.title : data.title) || effectiveTitle
      );
      setSubject(
        (useOfflineInstead ? preflightOffline?.subject : data.subject) || subject
      );
      setParsedQuestions(applied.questions);
      setWarnings([]);
      syncDuration(Math.max(5, Math.min(120, applied.questions.length * 2)));
      const missingNow = countMissingAnswers(applied.questions);
      setStatusMessage(
        missingNow > 0
          ? `Đã trích xuất ${applied.questions.length} câu hỏi (${missingNow} câu chưa có đáp án — bạn có thể thả file đáp án vào ô bên cạnh).`
          : `Đã trích xuất thành công ${applied.questions.length} câu hỏi đầy đủ đáp án.`
      );
    } catch {
      const fallbackText = (params?.textOverride ?? rawText).trim();
      if (fallbackText && !(params?.fileBase64 ?? uploadedFileInfo?.base64)) {
        const offline = parseQuizText(fallbackText, effectiveTitle);
        if (offline.questions.length > 0) {
          const applied =
            pendingAnswerKey.length > 0
              ? mergeAnswerKeyIntoQuestions(offline.questions, pendingAnswerKey)
              : { questions: offline.questions, matchedCount: 0 };
          setParsedQuestions(applied.questions);
          setWarnings(offline.warnings);
          setSubject(offline.subject);
          if (offline.title) setQuizTitle(offline.title);
          syncDuration(Math.max(5, Math.min(120, applied.questions.length * 2)));
          setStatusMessage(
            `Không kết nối được AI — đã tự động trích xuất ${applied.questions.length} câu bằng chế độ Offline.`
          );
          return;
        }
      }
      setErrorMsg(
        'Không kết nối được tới máy chủ AI (có thể đang ngoại tuyến). Bạn vẫn có thể dùng "Phân tích nhanh (Offline)" cho file Word/.txt hoặc văn bản thuần.'
      );
    } finally {
      setIsParsingAi(false);
    }
  };

  const handleOfflineParse = (
    textToParse = rawText,
    titleOverride?: string,
    extraFallbackKeys?: AnswerKeyEntry[]
  ) => {
    setErrorMsg(null);
    setStatusMessage(null);
    const result = parseQuizText(textToParse, titleOverride ?? quizTitle);
    let questions = result.questions;

    // Fill any still-missing answers using Word XML standout-color detection (e.g. red answers in Azota/McMix)
    let colorMatched = 0;
    if (extraFallbackKeys && extraFallbackKeys.length > 0 && questions.length > 0) {
      const byNum = new Map(extraFallbackKeys.map((e) => [e.number, e]));
      questions = questions.map((q, idx) => {
        if (!isQuestionMissingAnswer(q)) return q;
        const hit = byNum.get(idx + 1);
        if (q.type === 'mcq' && hit?.correctOption) {
          colorMatched += 1;
          return { ...q, correctOption: hit.correctOption, answerMissing: false };
        }
        return q;
      });
    }

    const applied =
      pendingAnswerKey.length > 0
        ? mergeAnswerKeyIntoQuestions(questions, pendingAnswerKey)
        : { questions, matchedCount: 0 };
    setParsedQuestions(applied.questions);
    const remainingMissing = countMissingAnswers(applied.questions);
    setWarnings(colorMatched > 0 && remainingMissing === 0 ? [] : result.warnings);
    if (applied.questions.length > 0) {
      setSubject(result.subject);
      if (result.title) setQuizTitle(result.title);
      syncDuration(Math.max(5, Math.min(120, applied.questions.length * 2)));
      setStatusMessage(
        remainingMissing > 0
          ? `Đã trích xuất ${applied.questions.length} câu (${remainingMissing} câu chưa có đáp án — thả file đáp án vào ô bên cạnh nếu có).`
          : colorMatched > 0
            ? `Đã trích xuất ${applied.questions.length} câu (tự nhận diện ${colorMatched} đáp án tô màu chữ trong file Word)!`
            : `Đã tạo xem trước ${applied.questions.length} câu hỏi (${result.formatDetected.toUpperCase()}).`
      );
    } else if (result.warnings.length > 0) {
      setErrorMsg(result.warnings[0]);
    }
  };

  const applyAnswerKeyEntries = (entries: AnswerKeyEntry[], fileName: string) => {
    setAnswerKeyFileName(fileName);
    if (entries.length === 0) {
      setErrorMsg(
        `Không tìm thấy bảng đáp án hợp lệ trong tệp "${fileName}". Hãy kiểm tra định dạng (VD: 1.A 2.B 3.C hoặc ảnh bảng đáp án rõ nét).`
      );
      return;
    }
    setPendingAnswerKey(entries);
    if (parsedQuestions.length > 0) {
      const merged = mergeAnswerKeyIntoQuestions(parsedQuestions, entries);
      setParsedQuestions(merged.questions);
      setWarnings([]);
      setStatusMessage(
        `Đã ghép thành công đáp án cho ${merged.matchedCount}/${parsedQuestions.length} câu từ "${fileName}"!`
      );
    } else {
      setStatusMessage(
        `Đã nạp sẵn ${entries.length} đáp án từ "${fileName}". Giờ bạn chỉ cần thả file đề thi vào ô bên trái để tự động ghép!`
      );
    }
  };

  const processAnswerKeyFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMessage(null);

    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|md|csv|tsv|json|tex)$/i.test(file.name);

    if (isTextLike) {
      try {
        const text = await file.text();
        applyAnswerKeyEntries(parseAnswerKeyText(text), file.name);
      } catch {
        setErrorMsg(`Không thể đọc tệp văn bản "${file.name}".`);
      }
      return;
    }

    if (/\.docx$/i.test(file.name)) {
      try {
        const buffer = await file.arrayBuffer();
        const mammoth = await import('mammoth');
        const htmlResult = await mammoth.default.convertToHtml(
          { arrayBuffer: buffer },
          { styleMap: ['highlight => mark', 'u => u'] }
        );
        const extracted = preprocessDocxHtml(htmlResult.value || '');
        applyAnswerKeyEntries(parseAnswerKeyText(extracted), file.name);
      } catch {
        setErrorMsg('Không thể đọc file Word đáp án (.docx) này.');
      }
      return;
    }

    const isBinary =
      file.type === 'application/pdf' ||
      file.type.startsWith('image/') ||
      /\.(pdf|png|jpe?g|webp)$/i.test(file.name);

    if (isBinary) {
      setIsParsingAnswerKey(true);
      try {
        const isImage =
          file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);
        if (!isImage && file.size > 3.2 * 1024 * 1024) {
          setErrorMsg('Tệp PDF đáp án vượt quá 3.2MB. Hãy chụp ảnh bảng đáp án hoặc chuyển sang .docx/.txt.');
          return;
        }
        const payload = isImage
          ? await compressImageToBase64(file)
          : { base64: await readFileToBase64(file), mimeType: file.type || 'application/pdf' };

        const res = await fetch('/api/parse-quiz', {
          method: 'POST',
          headers: buildAiRequestHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            mode: 'answer_key',
            fileBase64: payload.base64,
            mimeType: payload.mimeType,
            fileName: file.name,
            questionCount: parsedQuestions.length || undefined,
          }),
        });
        const rawBody = await res.text();
        let data: { answers?: AnswerKeyEntry[]; error?: string } = {};
        try {
          data = rawBody ? (JSON.parse(rawBody) as typeof data) : {};
        } catch {
          // Ignore
        }
        if (!res.ok) {
          setErrorMsg(data.error || `Không thể đọc tệp đáp án bằng AI (${res.status}).`);
          return;
        }
        applyAnswerKeyEntries(Array.isArray(data.answers) ? data.answers : [], file.name);
      } catch {
        setErrorMsg('Không kết nối được tới máy chủ AI để đọc ảnh/PDF đáp án.');
      } finally {
        setIsParsingAnswerKey(false);
      }
      return;
    }

    setErrorMsg('Định dạng tệp đáp án chưa hỗ trợ. Hãy dùng .docx, .txt, .pdf hoặc ảnh chụp bảng đáp án.');
  };

  const processFile = async (file: File) => {
    setErrorMsg(null);
    setStatusMessage(null);
    const cleanTitle = file.name.replace(/\.[^.]+$/, '') || 'Đề thi từ tệp';

    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|md|csv|tsv|json|tex)$/i.test(file.name);

    if (isTextLike) {
      try {
        const content = await file.text();
        setQuizTitle(cleanTitle);
        setUploadedFileInfo({
          name: file.name,
          mimeType: file.type || 'text/plain',
          isBinary: false,
        });
        setRawText(content);
        handleOfflineParse(content, cleanTitle);
      } catch {
        setErrorMsg(`Không thể đọc tệp "${file.name}".`);
      }
      return;
    }

    const isDocx =
      file.type ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      /\.docx$/i.test(file.name);

    if (isDocx) {
      try {
        const arrayBuffer = await file.arrayBuffer();
        const mammoth = await import('mammoth');
        const [{ value: html }, coloredKeys] = await Promise.all([
          mammoth.default.convertToHtml(
            { arrayBuffer },
            { styleMap: ['highlight => mark', 'u => u'] }
          ),
          extractColoredMcqAnswersFromDocx(arrayBuffer).catch(() => []),
        ]);
        const extractedText = preprocessDocxHtml(html);
        setQuizTitle(cleanTitle);
        setUploadedFileInfo({
          name: file.name,
          mimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          isBinary: false,
        });
        setRawText(extractedText);
        handleOfflineParse(extractedText, cleanTitle, coloredKeys);
      } catch {
        setErrorMsg(
          'Không thể đọc tệp Word (.docx) này. Hãy kiểm tra lại tệp không bị đặt mật khẩu hoặc thử lưu lại dạng .docx chuẩn.'
        );
      }
      return;
    }

    const isSupportedBinary =
      file.type === 'application/pdf' ||
      file.type.startsWith('image/') ||
      /\.(pdf|png|jpe?g|webp)$/i.test(file.name);

    if (isSupportedBinary) {
      const isImage =
        file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(file.name);

      if (!isImage && file.size > 3.2 * 1024 * 1024) {
        setErrorMsg(
          'Tệp PDF nặng hơn 3.2MB nên vượt giới hạn gửi lên AI. Bạn hãy tách bớt trang hoặc chuyển sang Word (.docx) để phân tích Offline ngay trên máy nhé.'
        );
        return;
      }

      let base64: string;
      let mimeType: string;
      try {
        if (isImage) {
          const compressed = await compressImageToBase64(file);
          base64 = compressed.base64;
          mimeType = compressed.mimeType;
        } else {
          base64 = await readFileToBase64(file);
          mimeType = file.type || 'application/pdf';
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Không thể đọc tệp đã chọn.');
        return;
      }

      setQuizTitle(cleanTitle);
      setRawText('');
      setUploadedFileInfo({
        name: file.name,
        mimeType,
        base64,
        isBinary: true,
      });
      await handleAiParse({
        textOverride: '',
        fileBase64: base64,
        mimeType,
        fileName: file.name,
        titleOverride: cleanTitle,
      });
      return;
    }

    setErrorMsg(
      'Định dạng tệp này chưa hỗ trợ đọc trực tiếp. Hãy dùng .docx, .txt, .md, .csv, .json, .pdf hoặc ảnh đề thi (.png/.jpg).'
    );
  };

  const handleDownloadSampleFile = () => {
    const blob = new Blob([SAMPLE_PASTE_TEXT], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'de-mau-sinh-hoc-khoi-b.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleUpdateMcqCorrect = (qId: string, label: OptionLabel) => {
    setParsedQuestions((prev) =>
      prev.map((q) => (q.id === qId ? { ...q, correctOption: label, answerMissing: false } : q))
    );
  };

  const handleToggleTrueFalseItem = (qId: string, subLabel: string) => {
    setParsedQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId || !q.subItems) return q;
        return {
          ...q,
          answerMissing: false,
          subItems: q.subItems.map((s) =>
            s.label === subLabel ? { ...s, isTrue: !s.isTrue } : s
          ),
        };
      })
    );
  };

  const handleUpdateShortAnswer = (qId: string, text: string) => {
    setParsedQuestions((prev) =>
      prev.map((q) =>
        q.id === qId
          ? {
              ...q,
              correctAnswerText: text,
              answerMissing: !text.trim() || undefined,
            }
          : q
      )
    );
  };

  const handleDeleteParsedQuestion = (qId: string) => {
    setParsedQuestions((prev) => prev.filter((q) => q.id !== qId));
  };

  const handleFinalize = (startImmediately: boolean) => {
    if (parsedQuestions.length === 0) {
      setErrorMsg('Chưa có câu hỏi nào để tạo bài test.');
      return;
    }
    const finalQuestions = shuffleQuizQuestions(
      parsedQuestions,
      shuffleQuestions,
      shuffleOptions
    );
    const pack: QuizPack = {
      id: `quiz-${Date.now()}`,
      title: quizTitle.trim() || 'Bài kiểm tra mới',
      subject,
      durationMinutes: Math.max(1, durationMinutes),
      questions: finalQuestions,
      createdAt: new Date().toISOString(),
      sourceType: uploadedFileInfo ? (uploadedFileInfo.isBinary ? 'ai' : 'file') : 'paste',
    };
    onSaveAndStartQuiz(pack, startImmediately);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[var(--color-ink)]">
            Thả file &amp; Tạo bài test tự động
          </h1>
          <p className="mt-1.5 text-sm text-[var(--color-ink-muted)]">
            Hỗ trợ trọn bộ đề THPT 2025/2026, ĐGNL (HSA, V-ACT, TSA), Azota/McMix, LaTeX (.tex), Word (.docx tô đỏ/gạch chân/bảng Đ-S), Excel/TSV, Aiken, PDF và ảnh chụp.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setUploadedFileInfo(null);
              setQuizTitle('Đề mẫu Sinh học 12 — Di truyền');
              setRawText(SAMPLE_PASTE_TEXT);
              handleOfflineParse(SAMPLE_PASTE_TEXT, 'Đề mẫu Sinh học 12 — Di truyền');
            }}
            className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
          >
            Nạp đề mẫu có giải thích
          </button>
          <button
            type="button"
            onClick={() => {
              setUploadedFileInfo(null);
              setQuizTitle('Đề mẫu Hóa – Sinh (Bảng đáp án cuối)');
              setRawText(SAMPLE_BOTTOM_KEY_TEXT);
              handleOfflineParse(
                SAMPLE_BOTTOM_KEY_TEXT,
                'Đề mẫu Hóa – Sinh (Bảng đáp án cuối)'
              );
            }}
            className="rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
          >
            Nạp mẫu bảng đáp án cuối
          </button>
          <button
            type="button"
            onClick={handleDownloadSampleFile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-surface)] px-3 py-2 text-xs font-medium text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tải file mẫu (.txt)</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Dual Dropzone (Question File + Separate Answer Key File) + Raw Input */}
        <div className="space-y-4 lg:col-span-6">
          {(() => {
            const missingCount = countMissingAnswers(parsedQuestions);
            const needsAnswerKey = parsedQuestions.length > 0 && missingCount > 0;
            return (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Box 1: Question File */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsDragging(false);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) void processFile(file);
                    }}
                    className={`relative overflow-hidden rounded-2xl border-2 border-dashed p-5 text-center transition-all duration-300 ${
                      isDragging || isParsingAi
                        ? 'border-[var(--color-rose-med)] bg-[var(--color-rose-tint)] shadow-md'
                        : 'border-[var(--color-border-warm)] bg-[var(--color-surface)] hover:border-[var(--color-rose-med)]/45'
                    }`}
                  >
                    {(isDragging || isParsingAi) && (
                      <div
                        aria-hidden="true"
                        className="animate-scanner-sweep pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-transparent via-[var(--color-rose-med)]/25 to-transparent"
                      />
                    )}
                    <motion.div
                      animate={
                        isDragging || isParsingAi
                          ? { y: [0, -5, 0], scale: [1, 1.08, 1] }
                          : { y: 0, scale: 1 }
                      }
                      transition={
                        isDragging || isParsingAi
                          ? { duration: 1.2, repeat: Infinity, ease: 'easeInOut' }
                          : { duration: 0.2 }
                      }
                    >
                      <UploadCloud
                        className="mx-auto h-8 w-8 text-[var(--color-rose-med)]"
                        aria-hidden="true"
                      />
                    </motion.div>
                    <p className="mt-2.5 text-xs font-semibold text-[var(--color-ink)] sm:text-sm">
                      1. Thả tệp đề thi
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
                      .docx, .txt, PDF hoặc ảnh chụp (tự nhận đáp án in đậm / tô màu / ký hiệu)
                    </p>
                    <div className="mt-3 flex justify-center">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="rounded-lg bg-[var(--color-surface-soft)] px-3.5 py-1.5 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-border-warm)] whitespace-nowrap"
                      >
                        Chọn tệp đề
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".docx,.txt,.md,.csv,.tsv,.json,.tex,.pdf,image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void processFile(file);
                          e.currentTarget.value = '';
                        }}
                      />
                    </div>
                    {uploadedFileInfo && (
                      <div className="mt-2.5 inline-flex max-w-full items-center gap-1.5 text-[11px] font-medium text-[var(--color-sage-med)]">
                        <FileText className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{uploadedFileInfo.name}</span>
                        <button
                          type="button"
                          onClick={() => setUploadedFileInfo(null)}
                          aria-label="Xóa tệp đề đã chọn"
                          className="rounded p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-rose-med)]"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Box 2: Separate Answer Key File */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDraggingAnswerKey(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setIsDraggingAnswerKey(false);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDraggingAnswerKey(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) void processAnswerKeyFile(file);
                    }}
                    className={`relative overflow-hidden rounded-2xl border-2 border-dashed p-5 text-center transition-all duration-300 ${
                      isDraggingAnswerKey || isParsingAnswerKey
                        ? 'border-[var(--color-sage-med)] bg-[var(--color-sage-tint)] shadow-md'
                        : needsAnswerKey
                          ? 'border-[var(--color-amber-med)] bg-[var(--color-amber-tint)]/55 ring-2 ring-[var(--color-amber-med)]/30'
                          : 'border-[var(--color-border-warm)] bg-[var(--color-surface)] hover:border-[var(--color-sage-med)]/50'
                    }`}
                  >
                    {(isDraggingAnswerKey || isParsingAnswerKey) && (
                      <div
                        aria-hidden="true"
                        className="animate-scanner-sweep pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-transparent via-[var(--color-sage-med)]/25 to-transparent"
                      />
                    )}
                    <FileCheck2
                      className={`mx-auto h-8 w-8 ${
                        needsAnswerKey
                          ? 'animate-heartbeat text-[var(--color-amber-med)]'
                          : 'text-[var(--color-sage-med)]'
                      }`}
                      aria-hidden="true"
                    />
                    <p className="mt-2.5 text-xs font-semibold text-[var(--color-ink)] sm:text-sm">
                      2. Thả tệp đáp án riêng
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--color-ink-muted)]">
                      Dùng khi file đề chưa có đáp án (.docx, .txt, PDF hoặc ảnh bảng đáp án)
                    </p>
                    <div className="mt-3 flex justify-center">
                      <button
                        type="button"
                        disabled={isParsingAnswerKey}
                        onClick={() => answerKeyInputRef.current?.click()}
                        className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                          needsAnswerKey
                            ? 'bg-[var(--color-amber-med)] text-white hover:opacity-90'
                            : 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)] hover:opacity-90'
                        }`}
                      >
                        {isParsingAnswerKey ? 'Đang đọc đáp án...' : 'Chọn tệp đáp án'}
                      </button>
                      <input
                        ref={answerKeyInputRef}
                        type="file"
                        accept=".docx,.txt,.md,.csv,.json,.pdf,image/*"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void processAnswerKeyFile(file);
                          e.currentTarget.value = '';
                        }}
                      />
                    </div>
                    {answerKeyFileName && (
                      <div className="mt-2.5 inline-flex max-w-full items-center gap-1.5 text-[11px] font-medium text-[var(--color-sage-med)]">
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span className="truncate">{answerKeyFileName}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setAnswerKeyFileName(null);
                            setPendingAnswerKey([]);
                          }}
                          aria-label="Xóa tệp đáp án đã nạp"
                          className="rounded p-0.5 text-[var(--color-ink-muted)] hover:text-[var(--color-rose-med)]"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {needsAnswerKey && (
                  <div
                    role="status"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-amber-med)]/35 bg-[var(--color-amber-tint)] px-3.5 py-2.5 text-xs text-[var(--color-ink)]"
                  >
                    <span className="leading-relaxed">
                      Phát hiện{' '}
                      <strong className="text-[var(--color-amber-med)]">
                        {missingCount}/{parsedQuestions.length} câu chưa có đáp án
                      </strong>
                      . Bạn có file hoặc ảnh bảng đáp án riêng không? Hãy thả vào ô{' '}
                      <strong>2. Thả tệp đáp án riêng</strong> bên trên để hệ thống tự ghép!
                    </span>
                    <button
                      type="button"
                      onClick={() => answerKeyInputRef.current?.click()}
                      className="rounded-lg bg-[var(--color-amber-med)] px-3 py-1 text-[11px] font-semibold text-white hover:opacity-90 whitespace-nowrap"
                    >
                      Nhập tệp đáp án ngay →
                    </button>
                  </div>
                )}
              </>
            );
          })()}

          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
            <label
              htmlFor="raw-quiz-textarea"
              className="block text-sm font-semibold text-[var(--color-ink)]"
            >
              Hoặc dán trực tiếp nội dung câu hỏi &amp; đáp án
            </label>
            <p className="mt-0.5 text-xs text-[var(--color-ink-muted)]">
              Hỗ trợ cả Trắc nghiệm A/B/C/D, Đúng/Sai a-b-c-d (Đ-S-Đ-S) và Trả lời ngắn
            </p>
            <textarea
              id="raw-quiz-textarea"
              rows={12}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                if (uploadedFileInfo?.isBinary) {
                  setUploadedFileInfo(null);
                }
              }}
              placeholder={`Ví dụ:\nCâu 1: Đơn vị cấu tạo cơ bản của NST là gì?\nA. Nucleosome\nB. Ribosome\nC. Polysome\nD. Centromere\nĐáp án: A`}
              className="mt-3 w-full rounded-xl border border-[var(--color-border-warm)] bg-[var(--color-canvas)] p-3.5 font-mono text-xs leading-relaxed text-[var(--color-ink)] focus:border-[var(--color-rose-med)] focus:outline-none"
            />

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => handleOfflineParse(rawText)}
                disabled={!rawText.trim() || isParsingAi}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] disabled:opacity-50 whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>Phân tích nhanh (Offline)</span>
              </button>

              <button
                type="button"
                onClick={() => void handleAiParse()}
                disabled={(!rawText.trim() && !uploadedFileInfo?.base64) || isParsingAi}
                className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2.5 text-xs font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-soft)] disabled:opacity-50 whitespace-nowrap"
              >
                <Sparkles className="h-4 w-4 text-[var(--color-rose-med)]" aria-hidden="true" />
                <span>{isParsingAi ? 'Đang trích xuất...' : 'Phân tích thông minh bằng AI'}</span>
              </button>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-xl bg-[var(--color-rose-tint)] p-3.5 text-xs leading-relaxed text-[var(--color-rose-med)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}

            {statusMessage && !errorMsg && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl bg-[var(--color-sage-tint)] p-3.5 text-xs font-medium text-[var(--color-sage-med)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{statusMessage}</span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Preview & Test Config */}
        <div className="space-y-5 lg:col-span-6">
          <div className="rounded-2xl border border-[var(--color-border-warm)] bg-[var(--color-surface)] p-5">
            <h2 className="font-display text-xl font-semibold text-[var(--color-ink)]">
              Cấu hình &amp; Xem trước bài kiểm tra
            </h2>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block text-xs font-medium text-[var(--color-ink-muted)] sm:col-span-2">
                Tên bài kiểm tra
                <input
                  type="text"
                  value={quizTitle}
                  onChange={(e) => setQuizTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm text-[var(--color-ink)]"
                />
              </label>

              <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
                Môn học
                <select
                  value={subject}
                  onChange={(e) => {
                    const nextSubject = e.target.value as Subject;
                    setSubject(nextSubject);
                    setParsedQuestions((prev) =>
                      prev.map((q) => ({ ...q, subject: nextSubject }))
                    );
                  }}
                  className="mt-1 w-full rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-3 py-2 text-sm text-[var(--color-ink)]"
                >
                  <option value="Sinh học">Sinh học</option>
                  <option value="Hóa học">Hóa học</option>
                  <option value="Toán học">Toán học</option>
                  <option value="Tiếng Anh">Tiếng Anh</option>
                  <option value="Khác">Khác</option>
                </select>
              </label>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-5 border-b border-[var(--color-border-warm)] pb-4">
              <label className="flex items-center gap-2 text-xs font-medium text-[var(--color-ink-muted)]">
                <span>Thời gian (phút):</span>
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={durationDraft}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDurationDraft(val);
                    const n = Number(val);
                    if (val !== '' && !Number.isNaN(n) && n >= 1 && n <= 180) {
                      setDurationMinutes(Math.round(n));
                    }
                  }}
                  onBlur={() => syncDuration(Number(durationDraft) || durationMinutes || 10)}
                  className="w-16 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1 text-sm font-mono text-[var(--color-ink)] tabular-nums"
                />
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-ink)]">
                <input
                  type="checkbox"
                  checked={shuffleQuestions}
                  onChange={(e) => setShuffleQuestions(e.target.checked)}
                  className="accent-[var(--color-rose-med)]"
                />
                <span>Trộn câu hỏi</span>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[var(--color-ink)]">
                <input
                  type="checkbox"
                  checked={shuffleOptions}
                  onChange={(e) => setShuffleOptions(e.target.checked)}
                  className="accent-[var(--color-rose-med)]"
                />
                <span>Trộn đáp án ABCD</span>
              </label>
            </div>

            {warnings.length > 0 && (
              <div className="mt-4 max-h-36 overflow-y-auto rounded-xl bg-[var(--color-amber-tint)] p-3.5 text-xs text-[var(--color-amber-med)]">
                <p className="font-semibold">Lưu ý cần kiểm tra lại ({warnings.length}):</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {warnings.map((w, idx) => (
                    <li key={idx}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {parsedQuestions.length === 0 ? (
              <div className="mt-6 rounded-xl bg-[var(--color-surface-soft)] p-8 text-center">
                <p className="text-sm font-medium text-[var(--color-ink)]">
                  Chưa có câu hỏi nào được tạo
                </p>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  Thả tệp hoặc bấm “Nạp đề mẫu” ở góc trên bên phải để xem thử cấu trúc bài test ngay.
                </p>
              </div>
            ) : (
              <>
                <div className="mt-4 max-h-[420px] divide-y divide-[var(--color-border-warm)] overflow-y-auto pr-1">
                  {parsedQuestions.map((q, idx) => {
                    const prevPassage = idx > 0 ? parsedQuestions[idx - 1].passage : undefined;
                    const showPassageHeader = Boolean(q.passage && q.passage !== prevPassage);
                    return (
                    <div
                      key={q.id}
                      className="py-4 first:pt-1 last:pb-1"
                    >
                      {showPassageHeader && q.passage && (
                        <PassageCard
                          passage={q.passage}
                          title={q.passageTitle}
                          defaultExpanded={false}
                          compact
                          className="mb-3"
                        />
                      )}
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-xs font-medium text-[var(--color-ink-muted)]">
                          Câu {idx + 1} ·{' '}
                          {q.type === 'mcq'
                            ? 'Trắc nghiệm 4 lựa chọn'
                            : q.type === 'true_false'
                              ? 'Đúng / Sai (4 ý)'
                              : 'Trả lời ngắn'}
                          {q.passage && !showPassageHeader ? ' · Đọc hiểu' : ''}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleDeleteParsedQuestion(q.id)}
                          aria-label={`Xóa câu ${idx + 1}`}
                          className="text-[var(--color-ink-muted)] hover:text-[var(--color-rose-med)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      <p className="mt-1.5 whitespace-pre-line text-sm font-medium text-[var(--color-ink)] break-words">
                        <MathText text={q.prompt} />
                      </p>

                      {q.type === 'mcq' && q.options && (
                        <div className="mt-2.5 space-y-1.5">
                          {q.options.map((opt, optIdx) => {
                            const isCorrect = q.correctOption === opt.label;
                            return (
                              <button
                                key={`${q.id}-${opt.label}-${optIdx}`}
                                type="button"
                                onClick={() => handleUpdateMcqCorrect(q.id, opt.label)}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-xs transition-colors ${
                                  isCorrect
                                    ? 'bg-[var(--color-sage-tint)] font-semibold text-[var(--color-sage-med)]'
                                    : 'bg-[var(--color-canvas)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
                                }`}
                              >
                                <span className="min-w-0 break-words">
                                  {opt.label}. <MathText text={opt.text} />
                                </span>
                                {isCorrect && <span className="shrink-0">Đáp án đúng</span>}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {q.type === 'true_false' && q.subItems && (
                        <div className="mt-2.5 space-y-1.5">
                          {q.subItems.map((sub, subIdx) => (
                            <div
                              key={`${q.id}-${sub.label}-${subIdx}`}
                              className="flex items-center justify-between gap-2 rounded-lg bg-[var(--color-canvas)] px-3 py-1.5 text-xs"
                            >
                              <span className="min-w-0 break-words text-[var(--color-ink)]">
                                {sub.label}) <MathText text={sub.text} />
                              </span>
                              <button
                                type="button"
                                onClick={() => handleToggleTrueFalseItem(q.id, sub.label)}
                                className={`rounded px-2 py-0.5 font-semibold shrink-0 ${
                                  sub.isTrue
                                    ? 'bg-[var(--color-sage-tint)] text-[var(--color-sage-med)]'
                                    : 'bg-[var(--color-rose-tint)] text-[var(--color-rose-med)]'
                                }`}
                              >
                                {sub.isTrue ? 'Đúng' : 'Sai'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {q.type === 'short_answer' && (
                        <div className="mt-2 flex items-center gap-2">
                          <span className="text-xs font-medium text-[var(--color-ink-muted)] shrink-0">
                            Đáp số:
                          </span>
                          <input
                            type="text"
                            value={q.correctAnswerText ?? ''}
                            onChange={(e) => handleUpdateShortAnswer(q.id, e.target.value)}
                            placeholder="Nhập đáp số chuẩn..."
                            aria-label={`Đáp số câu ${idx + 1}`}
                            className="w-40 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--color-sage-med)] focus:border-[var(--color-rose-med)] focus:outline-none"
                          />
                        </div>
                      )}

                      {q.explanation && (
                        <p className="mt-2 text-xs leading-relaxed text-[var(--color-ink-muted)] break-words">
                          Giải thích: <MathText text={q.explanation} />
                        </p>
                      )}
                    </div>
                    );
                  })}
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-[var(--color-border-warm)] pt-4">
                  <button
                    type="button"
                    onClick={() => handleFinalize(true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-rose-med)] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-rose-med-hover)] whitespace-nowrap"
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    <span>Lưu &amp; Làm bài ngay ({parsedQuestions.length} câu)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFinalize(false)}
                    className="inline-flex items-center gap-2 rounded-lg border border-[var(--color-border-warm)] bg-[var(--color-canvas)] px-4 py-2.5 text-sm font-medium text-[var(--color-ink)] hover:bg-[var(--color-surface-soft)] whitespace-nowrap"
                  >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    <span>Chỉ lưu vào kho đề</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
