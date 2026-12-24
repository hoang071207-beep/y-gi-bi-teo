# Trạm Ôn Y

**Không gian ôn tập dành cho sĩ tử khối B.** Tạo đề luyện tập từ tài liệu, ôn lại lỗi sai và duy trì nhịp học tập trong một giao diện tập trung.

## Tính năng

- Tạo bộ câu hỏi từ đề thi và tài liệu ôn tập.
- Luyện tập với các dạng trắc nghiệm, đúng/sai và trả lời ngắn.
- Xem lại câu trả lời chưa chính xác trong khu vực ôn lỗi sai.
- Theo dõi quá trình ôn tập và sử dụng đồng hồ học tập.
- Hỗ trợ phân tích tài liệu bằng AI; một số định dạng văn bản cũng có thể được phân tích nhanh ngoại tuyến.

## Công nghệ

React, TypeScript, Vite và Express.

## Bắt đầu

### Yêu cầu

- Node.js
- npm
- Khóa Gemini API để sử dụng các tính năng AI cần kết nối API

### Cài đặt và chạy ở môi trường phát triển

```bash
git clone https://github.com/hoang071207-beep/y-gi-bi-teo.git
cd y-gi-bi-teo
npm install
cp .env.example .env
```

Mở `.env`, điền khóa API:

```env
GEMINI_API_KEY=your_gemini_api_key
```

Sau đó khởi chạy ứng dụng:

```bash
npm run dev
```

Ứng dụng mặc định chạy tại `http://localhost:3000`.

> Giữ khóa API ở phía máy chủ trong `.env`; không đưa khóa bí mật vào mã nguồn hoặc commit lên Git.

## Lệnh thường dùng

| Lệnh | Mô tả |
| --- | --- |
| `npm run dev` | Chạy máy chủ và ứng dụng ở chế độ phát triển |
| `npm run build` | Tạo bản dựng production trong thư mục `dist` |
| `npm start` | Chạy máy chủ ứng dụng |
| `npm run preview` | Xem trước bản dựng Vite |
| `npm run lint` | Kiểm tra kiểu TypeScript |

## Cấu hình môi trường

Tham khảo `.env.example` để xem danh sách biến môi trường. `GEMINI_API_KEY` được dùng cho các chức năng AI; `APP_PASSCODE` có thể được đặt để yêu cầu mã truy cập cho các API AI. Một số nhà cung cấp AI dự phòng và `APP_URL` là tùy chọn.

Để triển khai production, tạo bản dựng bằng `npm run build`, cấu hình biến môi trường trên máy chủ, đặt `NODE_ENV=production` và chạy `npm start`.
