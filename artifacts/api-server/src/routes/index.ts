import { Router, type IRouter } from "express";
import healthRouter from "./health";
import quranRouter from "./quran";
import reviewsRouter from "./reviews";
import inboxRouter from "./inbox";
import remindersRouter from "./reminders";

const router: IRouter = Router();

router.use(healthRouter);
router.use(quranRouter);
router.use(reviewsRouter);
router.use(inboxRouter);
router.use(remindersRouter);

export default router;
