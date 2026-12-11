import { Router, type IRouter } from "express";
import healthRouter from "./health";
import quranRouter from "./quran";
import reviewsRouter from "./reviews";
import inboxRouter from "./inbox";

const router: IRouter = Router();

router.use(healthRouter);
router.use(quranRouter);
router.use(reviewsRouter);
router.use(inboxRouter);

export default router;
