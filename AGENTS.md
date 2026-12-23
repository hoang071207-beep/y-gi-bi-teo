# Trạm Ôn Y — Project Rules

## 1. Quy trình Test & Đẩy GitHub / Vercel
- **Không tự ý push/deploy lên GitHub `main`** sau khi sửa code, trừ khi người dùng yêu cầu đẩy rõ ràng.
- Luôn chạy test + build cục bộ và mở server `http://localhost:3000` (ngoài sandbox) để người dùng tự kiểm tra trước.
- Chỉ đẩy lên `main` sau khi người dùng xác nhận đã test ổn.

## 2. Môi trường Windows (thư mục chứa ký tự `&`)
- Tên thư mục dự án có `&` làm `cmd.exe` cắt đường dẫn khi gọi `npm run` / `npx`.
- Khi chạy test, typecheck hoặc build bằng lệnh shell, gọi trực tiếp `node`:
  - Test: `node ./node_modules/tsx/dist/cli.mjs --test <files>`
  - Lint: `node ./node_modules/typescript/bin/tsc --noEmit`
  - Build: `node ./node_modules/vite/bin/vite.js build`

## 3. Vercel Serverless Functions (`api/*.ts`, Node 26 ESM)
- `package.json` đặt `"type": "module"`. Các handler trong `api/` phải viết **tự độc lập** (không import tương đối ra `../src/...` để tránh lỗi `ERR_MODULE_NOT_FOUND` trên Vercel).
- Luôn `.trim()` `process.env.GEMINI_API_KEY`.
- Model Gemini mặc định: `process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'`.
- Với `npm install`, luôn kiểm tra tương thích `esbuild` với `vite` (tránh lỗi `ERESOLVE` trên Vercel).

## 4. Quy tắc Frontend & Dữ liệu
- Giữ nguyên toàn bộ khóa `localStorage` hiện có; luôn bọc `localStorage.setItem` trong `try/catch`.
- Không thực hiện side-effect (`onFinishAttempt`, `setState` khác) bên trong updater của `setSecondsLeft((prev) => ...)`; chỉ khởi tạo timer sau khi `activeQuiz.id` đã sẵn sàng.
- Với `ChillMiniPlayer`: nạp sẵn `youtube.com/iframe_api`, và dùng hàng đợi ref để tạo `YT.Player` sau khi khung `200×200px` đã mount vào DOM.
