import { Router, RequestHandler } from 'express';
import multer from 'multer';
import authMiddleware from '../middlewares/authentication';
import { stylist, virtualTryOn } from '../controllers/virtualTryOn.controller';

const route = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 3, fieldSize: 1024 },
}).single('humanImage');

const photo: RequestHandler = (req, res, next) => upload(req, res, error => {
  if (!error) return next();
  res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
    .json({ error: 'Upload one photo no larger than 10 MB.' });
});

route.post('/stylist', photo, stylist);
route.post('/', authMiddleware, photo, virtualTryOn);
export default route;
