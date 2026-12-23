import multer from 'multer';
import path from 'path';
import fs from 'fs';

const IMAGE_MIMES = ['image/jpeg', 'image/jpg', 'image/png'];
const SO_MIMES = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];

function makeUploader(subdir, allowedMimes, maxSizeMB = 8) {
  const destDir = path.resolve(process.cwd(), 'uploads', subdir);
  fs.mkdirSync(destDir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, destDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      const safeBase = path
        .basename(file.originalname, ext)
        .replace(/[^a-zA-Z0-9-_]/g, '_')
        .slice(0, 40);
      cb(null, `${Date.now()}-${Math.round(Math.random() * 1e6)}-${safeBase}${ext}`);
    },
  });

  return multer({
    storage,
    limits: { fileSize: maxSizeMB * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (allowedMimes.includes(file.mimetype)) {
        cb(null, true);
      } else {
        cb(new Error('Format file tidak didukung. Gunakan JPG, JPEG, PNG' + (allowedMimes.includes('application/pdf') ? ', atau PDF.' : '.')));
      }
    },
  });
}

export const uploadCatalog = makeUploader('catalog', IMAGE_MIMES, 5);
export const uploadFleet = makeUploader('fleet', IMAGE_MIMES, 5);
export const uploadProof = makeUploader('proofs', IMAGE_MIMES, 8);
export const uploadSO = makeUploader('so', SO_MIMES, 10);
