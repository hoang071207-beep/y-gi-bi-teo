import type {
  EncouragementNote,
  FlashcardItem,
  MistakeCase,
  QuizPack,
  ScoreHistoryEntry,
  StudyProfile,
} from '../types/study';

export const SAMPLE_PASTE_TEXT = `Câu 1: Trong quá trình nhân đôi ADN ở sinh vật nhân sơ, enzyme nào có vai trò lắp ráp các nucleotide tự do theo nguyên tắc bổ sung?
A. ADN polymerase
B. ARN polymerase
C. Ligase
D. Restrictase
Đáp án: A
Giải thích: ADN polymerase tổng hợp mạch mới theo chiều 5' -> 3' bằng cách lắp ráp các nucleotide tự do theo nguyên tắc bổ sung.

Câu 2: Phân tử mARN trưởng thành ở sinh vật nhân thực KHÔNG chứa thành phần nào sau đây?
A. Bộ ba mở đầu AUG
B. Các đoạn intron
C. Các đoạn exon
D. Bộ ba kết thúc
Đáp án: B
Giải thích: Sau khi cắt bỏ intron và nối exon, mARN trưởng thành ở sinh vật nhân thực chỉ còn các đoạn exon mã hóa.

Câu 3: Khi nói về cơ chế di truyền ở cấp độ phân tử, các phát biểu sau đây đúng hay sai?
a) Quá trình phiên mã diễn ra theo nguyên tắc bổ sung nhưng không theo nguyên tắc bán bảo toàn.
b) Trên một phân tử mARN, nhiều ribosome có thể cùng trượt qua tạo thành polysome để tăng hiệu suất tổng hợp protein.
c) Quá trình dịch mã ở tế bào nhân thực diễn ra trong nhân tế bào.
d) Đột biến thay thế một cặp nucleotide luôn làm thay đổi toàn bộ các amino acid từ vị trí đột biến trở về sau.
Đáp án: Đ-Đ-S-S
Giải thích: Dịch mã diễn ra ở tế bào chất (không phải trong nhân); đột biến thay thế 1 cặp nu thường chỉ ảnh hưởng tối đa 1 bộ ba (hoặc không đổi do tính thoái hóa).

Câu 4: Một đoạn phân tử ADN có tổng số 3000 nucleotide, trong đó số nucleotide loại A chiếm 20%. Số nucleotide loại G của đoạn ADN này là bao nhiêu?
Đáp án: 900
Giải thích: A + G = 50% tổng số nucleotide -> %G = 50% - 20% = 30%. Vậy G = 30% × 3000 = 900.`;

export const SAMPLE_BOTTOM_KEY_TEXT = `Câu 1: Đơn vị cấu tạo cơ bản của nhiễm sắc thể ở sinh vật nhân thực là gì?
A. Nucleosome
B. Ribosome
C. Polysome
D. Centromere

Câu 2: Chất nào sau đây thuộc loại amino acid thiết yếu hoặc có tính lưỡng tính?
A. Alanine
B. Ethanol
C. Ethyl acetate
D. Glucose

Câu 3: Trong phản ứng xà phòng hóa ethyl acetate bằng dung dịch NaOH đun nóng, sản phẩm muối thu được là:
A. CH3COONa
B. HCOONa
C. C2H5ONa
D. CH3ONa

BẢNG ĐÁP ÁN
1.A 2.A 3.A`;

export const INITIAL_STUDY_PROFILE: StudyProfile = {
  studentName: 'Bác sĩ tương lai',
  targetSchool: 'Đại Học Y Dược Thành Phố Hồ Chí Minh',
  examDate: '2027-06-26',
  targetScore: 29.5,
  completedShifts: 4,
  totalFocusMinutes: 180,
};

export const SEED_QUIZZES: QuizPack[] = [
  {
    id: 'seed-bio-genetics',
    title: 'Sinh học 12 — Di truyền phân tử & Bẫy Đúng/Sai',
    subject: 'Sinh học',
    durationMinutes: 12,
    createdAt: '2026-12-20T08:00:00.000Z',
    sourceType: 'sample',
    questions: [
      {
        id: 'bio-q1',
        type: 'mcq',
        subject: 'Sinh học',
        prompt:
          'Ở sinh vật nhân sơ, enzyme nào trực tiếp xúc tác tổng hợp đoạn mồi ARN trong quá trình tái bản ADN?',
        options: [
          { label: 'A', text: 'ARN polymerase (Primase)' },
          { label: 'B', text: 'ADN polymerase III' },
          { label: 'C', text: 'Helicase' },
          { label: 'D', text: 'Ligase' },
        ],
        correctOption: 'A',
        explanation:
          'ADN polymerase không thể tự khởi đầu tổng hợp mạch mới nên cần enzyme ARN polymerase tổng hợp đoạn mồi có đầu 3\'-OH tự do.',
      },
      {
        id: 'bio-q2',
        type: 'mcq',
        subject: 'Sinh học',
        prompt:
          'Trong mô hình cấu trúc Operon Lac của E. coli, vùng vận hành (Operator - O) là nơi:',
        options: [
          { label: 'A', text: 'Protein ức chế bám vào để ngăn cản phiên mã' },
          { label: 'B', text: 'ARN polymerase bám vào để khởi đầu phiên mã' },
          { label: 'C', text: 'Mang thông tin quy định tổng hợp protein ức chế' },
          { label: 'D', text: 'Lactose liên kết trực tiếp để bất hoạt gen cấu trúc' },
        ],
        correctOption: 'A',
        explanation:
          'Vùng P (Promoter) mới là nơi ARN polymerase bám vào; vùng O (Operator) là vị trí protein ức chế liên kết để chặn phiên mã.',
      },
      {
        id: 'bio-q3',
        type: 'true_false',
        subject: 'Sinh học',
        prompt:
          'Xét các phát biểu về đột biến gen và điều hòa hoạt động gen ở sinh vật nhân sơ:',
        subItems: [
          {
            label: 'a',
            text: 'Đột biến điểm dạng mất một cặp nucleotide thường làm thay đổi khung đọc từ vị trí đột biến trở về sau.',
            isTrue: true,
          },
          {
            label: 'b',
            text: 'Khi môi trường không có lactose, gen điều hòa R ngừng phiên mã.',
            isTrue: false,
          },
          {
            label: 'c',
            text: 'Các gen cấu trúc Z, Y, A trong cùng một Operon Lac có số lần phiên mã bằng nhau.',
            isTrue: true,
          },
          {
            label: 'd',
            text: 'Mọi đột biến gen đều biểu hiện ngay thành kiểu hình ở cơ thể mang đột biến.',
            isTrue: false,
          },
        ],
        explanation:
          'Gen điều hòa R phiên mã liên tục dù có hay không có lactose; đột biến gen lặn ở thể dị hợp chưa biểu hiện thành kiểu hình ngay.',
      },
      {
        id: 'bio-q4',
        type: 'short_answer',
        subject: 'Sinh học',
        prompt:
          'Một gen dài 510 nm và có 3900 liên kết hydro. Số nucleotide loại Guanine (G) của gen này là bao nhiêu?',
        correctAnswerText: '900',
        explanation:
          'Tổng số nu N = (510 × 10 × 2) / 3,4 = 3000. Ta có 2A + 2G = 3000 và 2A + 3G = 3900 => G = 3900 - 3000 = 900.',
      },
    ],
  },
  {
    id: 'seed-chem-ester',
    title: 'Hóa học 12 — Ester, Lipid & Amino Acid trọng tâm',
    subject: 'Hóa học',
    durationMinutes: 10,
    createdAt: '2026-12-21T08:00:00.000Z',
    sourceType: 'sample',
    questions: [
      {
        id: 'chem-q1',
        type: 'mcq',
        subject: 'Hóa học',
        prompt:
          'Thủy phân hoàn toàn ethyl acetate (CH3COOC2H5) trong dung dịch NaOH dư, đun nóng thu được muối có công thức là:',
        options: [
          { label: 'A', text: 'CH3COONa' },
          { label: 'B', text: 'C2H5COONa' },
          { label: 'C', text: 'HCOONa' },
          { label: 'D', text: 'C2H5ONa' },
        ],
        correctOption: 'A',
        explanation: 'CH3COOC2H5 + NaOH -> CH3COONa + C2H5OH.',
      },
      {
        id: 'chem-q2',
        type: 'mcq',
        subject: 'Hóa học',
        prompt:
          'Chất nào sau đây vừa tác dụng với dung dịch HCl, vừa tác dụng với dung dịch NaOH?',
        options: [
          { label: 'A', text: 'Glycine (H2N-CH2-COOH)' },
          { label: 'B', text: 'Ethylamine (C2H5NH2)' },
          { label: 'C', text: 'Acetic acid (CH3COOH)' },
          { label: 'D', text: 'Methyl formate (HCOOCH3)' },
        ],
        correctOption: 'A',
        explanation:
          'Glycine là amino acid có cả nhóm -NH2 (tính base) và nhóm -COOH (tính acid) nên có tính chất lưỡng tính.',
      },
      {
        id: 'chem-q3',
        type: 'true_false',
        subject: 'Hóa học',
        prompt: 'Nhận định về tính chất của chất béo và carbohydrate:',
        subItems: [
          {
            label: 'a',
            text: 'Chất béo là triester của glycerol với các acid béo.',
            isTrue: true,
          },
          {
            label: 'b',
            text: 'Triolein có khả năng tham gia phản ứng cộng H2 (xúc tác Ni, t°) tạo tristearin.',
            isTrue: true,
          },
          {
            label: 'c',
            text: 'Saccharose tham gia phản ứng tráng bạc tạo kết tủa Ag.',
            isTrue: false,
          },
          {
            label: 'd',
            text: 'Phản ứng thủy phân chất béo trong môi trường kiềm là phản ứng thuận nghịch.',
            isTrue: false,
          },
        ],
        explanation:
          'Saccharose không có nhóm -CHO tự do nên không tráng bạc; phản ứng xà phòng hóa (môi trường kiềm) xảy ra một chiều.',
      },
      {
        id: 'chem-q4',
        type: 'short_answer',
        subject: 'Hóa học',
        prompt:
          'Đun nóng 8,8 gam ethyl acetate (M = 88) với dung dịch NaOH vừa đủ. Khối lượng muối CH3COONa (M = 82) thu được là bao nhiêu gam?',
        correctAnswerText: '8,2',
        explanation:
          'n(CH3COOC2H5) = 8,8 / 88 = 0,1 mol -> n(CH3COONa) = 0,1 mol -> m = 0,1 × 82 = 8,2 gam.',
      },
    ],
  },
];

export const SEED_MISTAKES: MistakeCase[] = [
  {
    id: 'case-seed-1',
    question: SEED_QUIZZES[0].questions[1],
    userAnswerSummary: 'Chọn B (Nhầm vùng P và vùng O)',
    diagnosis: 'Bị bẫy từ khóa',
    note: 'Nhớ mẹo: P (Promoter) = Pám của ARN polymerase; O (Operator) = Ổ khóa chặn của protein ức chế.',
    consecutiveCorrect: 1,
    status: 'Đang điều trị',
    createdAt: '2026-12-20T10:00:00.000Z',
    nextReviewAt: '2026-12-21T10:00:00.000Z',
  },
  {
    id: 'case-seed-2',
    question: SEED_QUIZZES[1].questions[2],
    userAnswerSummary: 'c) Đ (Nhầm Saccharose tráng bạc)',
    diagnosis: 'Quên lý thuyết',
    note: 'Chỉ Glucose và Fructose (trong môi trường kiềm) mới tráng bạc; Saccharose thì KHÔNG!',
    consecutiveCorrect: 0,
    status: 'Đang điều trị',
    createdAt: '2026-12-21T14:00:00.000Z',
    nextReviewAt: '2026-12-21T20:00:00.000Z',
  },
];

export const SEED_NOTES: EncouragementNote[] = [
  {
    id: 'note-1',
    text: 'Hôm nay làm sai một câu cũng tốt lắm rồi, vì sai lúc ôn là né được một bẫy lúc đi thi thật đó. Nghỉ tay uống ngụm nước ấm nha!',
    author: 'Góc cổ vũ',
    category: 'Động viên',
    createdAt: '2026-12-20T08:00:00.000Z',
  },
  {
    id: 'note-2',
    text: 'Mỗi ca học 45 phút xong nhớ nhìn ra xa 20 giây và duỗi vai nhé. Bác sĩ tương lai phải giữ sức khỏe đầu tiên đó!',
    author: 'Nhắc nhẹ sức khỏe',
    category: 'Nhắc sức khỏe',
    createdAt: '2026-12-20T09:00:00.000Z',
  },
  {
    id: 'note-3',
    text: 'Đọc câu Đúng/Sai nhớ gạch chân các từ tuyệt đối như "luôn luôn", "tất cả", "không bao giờ", "chỉ" — 80% bẫy nằm ở đây.',
    author: 'Mẹo phòng thi',
    category: 'Mẹo thi',
    createdAt: '2026-12-21T08:00:00.000Z',
  },
  {
    id: 'note-4',
    text: 'Áo blouse trắng đang đợi ở phía trước, cứ đi từng bước nhỏ nhưng chắc chắn mỗi ngày nhé. Tin ở bạn rất nhiều!',
    author: 'Người gửi tặng app',
    category: 'Động viên',
    createdAt: '2026-12-21T20:00:00.000Z',
  },
];

export const SEED_FLASHCARDS: FlashcardItem[] = [
  {
    id: 'fc-bio-1',
    subject: 'Sinh học',
    front: 'Phân biệt vai trò của vùng P (Promoter) và vùng O (Operator) trong Operon Lac',
    back: 'P (Promoter): nơi ARN polymerase bám vào khởi đầu phiên mã. O (Operator): nơi protein ức chế bám vào để ngăn cản phiên mã.',
    mastered: false,
    createdAt: '2026-12-20T08:00:00.000Z',
  },
  {
    id: 'fc-bio-2',
    subject: 'Sinh học',
    front: 'Công thức liên hệ chiều dài L (Å) và tổng số nucleotide N của ADN kép',
    back: 'N = (2 × L) / 3,4 (với 1 nm = 10 Å). Số chu kỳ xoắn C = N / 20. Số liên kết hydro H = 2A + 3G = N + G.',
    mastered: false,
    createdAt: '2026-12-20T08:05:00.000Z',
  },
  {
    id: 'fc-chem-1',
    subject: 'Hóa học',
    front: 'Những carbohydrate và ester nào có phản ứng tráng bạc (AgNO3/NH3)?',
    back: 'Glucose, Fructose (trong môi trường kiềm chuyển hóa), và Ester của formic acid (HCOOR). Saccharose, tinh bột, cellulose KHÔNG tráng bạc.',
    mastered: false,
    createdAt: '2026-12-20T08:10:00.000Z',
  },
  {
    id: 'fc-chem-2',
    subject: 'Hóa học',
    front: 'Ester thủy phân trong NaOH khi nào tạo ra aldehyde hoặc ketone?',
    back: 'R-COO-CH=CH-R\' tạo aldehyde; R-COO-C(R\'\')=CH-R\' tạo ketone; R-COO-C6H5 (ester của phenol) tạo 2 muối + H2O (tỉ lệ 1:2 với NaOH).',
    mastered: false,
    createdAt: '2026-12-20T08:15:00.000Z',
  },
  {
    id: 'fc-math-1',
    subject: 'Toán học',
    front: 'Điều kiện để hàm số bậc 3 y = ax³ + bx² + cx + d (a ≠ 0) có 2 cực trị',
    back: 'Phương trình y\' = 3ax² + 2bx + c = 0 có 2 nghiệm phân biệt ⇔ Δ\' = b² - 3ac > 0.',
    mastered: false,
    createdAt: '2026-12-20T08:20:00.000Z',
  },
];

export const SEED_SCORE_HISTORY: ScoreHistoryEntry[] = [
  {
    id: 'hist-1',
    quizId: 'seed-bio-genetics',
    quizTitle: 'Sinh học 12 — Di truyền phân tử & Bẫy Đúng/Sai',
    subject: 'Sinh học',
    scoreOutOfTen: 7.14,
    correctCount: 3,
    totalCount: 4,
    elapsedSeconds: 310,
    submittedAt: '2026-12-20T15:00:00.000Z',
    questionStats: [
      {
        questionId: 'bio-q1',
        subject: 'Sinh học',
        type: 'mcq',
        earnedPoints: 0.25,
        maxPoints: 0.25,
        isFullyCorrect: true,
      },
      {
        questionId: 'bio-q2',
        subject: 'Sinh học',
        type: 'mcq',
        earnedPoints: 0.25,
        maxPoints: 0.25,
        isFullyCorrect: true,
      },
      {
        questionId: 'bio-q3',
        subject: 'Sinh học',
        type: 'true_false',
        earnedPoints: 0.5,
        maxPoints: 1,
        isFullyCorrect: false,
      },
      {
        questionId: 'bio-q4',
        subject: 'Sinh học',
        type: 'short_answer',
        earnedPoints: 0.25,
        maxPoints: 0.25,
        isFullyCorrect: true,
      },
    ],
  },
  {
    id: 'hist-2',
    quizId: 'seed-chem-ester',
    quizTitle: 'Hóa học 12 — Ester, Lipid & Amino Acid trọng tâm',
    subject: 'Hóa học',
    scoreOutOfTen: 9.25,
    correctCount: 3,
    totalCount: 4,
    elapsedSeconds: 265,
    submittedAt: '2026-12-21T16:30:00.000Z',
  },
];
