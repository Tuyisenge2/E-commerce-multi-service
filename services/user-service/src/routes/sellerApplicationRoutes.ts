import express from "express";
import { asyncHandler } from "../requestErrors";
import authentication from "../middlewares/auth";
import {
	approve,
	cancelMine,
	list,
	mine,
	reject,
	submit,
	validId,
	validate,
} from "../controllers/sellerApplicationController";
import {
	applicationSchema,
	approveSchema,
	listQuerySchema,
	rejectSchema,
} from "../validations/sellerApplication.validation";

/** Mounted at /api/v1/seller-applications */
const sellerApplicationRoutes = express.Router();

// Buyer side
sellerApplicationRoutes.post(
	"/",
	asyncHandler(authentication.authenticateUser),
	validate(applicationSchema),
	asyncHandler(submit),
);
sellerApplicationRoutes.get(
	"/me",
	asyncHandler(authentication.authenticateUser),
	asyncHandler(mine),
);
sellerApplicationRoutes.patch(
	"/me/cancel",
	asyncHandler(authentication.authenticateUser),
	asyncHandler(cancelMine),
);

// Admin side
sellerApplicationRoutes.get(
	"/",
	asyncHandler(authentication.isAdmin),
	validate(listQuerySchema, "query"),
	asyncHandler(list),
);
sellerApplicationRoutes.patch(
	"/:id/approve",
	asyncHandler(authentication.isAdmin),
	validId,
	validate(approveSchema),
	asyncHandler(approve),
);
sellerApplicationRoutes.patch(
	"/:id/reject",
	asyncHandler(authentication.isAdmin),
	validId,
	validate(rejectSchema),
	asyncHandler(reject),
);

export default sellerApplicationRoutes;
