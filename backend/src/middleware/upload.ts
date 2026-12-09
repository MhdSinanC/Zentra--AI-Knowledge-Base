import multer from 'multer';
import { AppError } from './errorHandler';

export const MAX_PDF_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

export const uploadPdfMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PDF_SIZE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const isPdfMime = file.mimetype === 'application/pdf';
    const isPdfExt = file.originalname.toLowerCase().endsWith('.pdf');

    if (!isPdfMime && !isPdfExt) {
      cb(new AppError(400, 'INVALID_FILE_TYPE', 'Only PDF files are allowed'));
      return;
    }

    cb(null, true);
  },
}).single('file');
