import { NextFunction, Request, Response } from "express";
import { ObjectSchema } from "joi";
import { ExpandedRequest } from "../middlewares/auth";
import {
	ServiceResult,
	approveApplication,
	cancelMyApplication,
	getMyApplication,
	listApplications,
	rejectApplication,
	submitApplication,
} from "../services/sellerApplication.service";
import { sendResponse } from "../utils/http.exception";

const UUID =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const reply = (res: Response, result: ServiceResult) =>
	result.ok
		? sendResponse(res, result.status, "SUCCESS", result.message, result.data)
		: sendResponse(res, result.status, "FAILED", result.message);

/** Validates req.body (or req.query) and replaces it with the cleaned value. */
export const validate =
	(schema: ObjectSchema, source: "body" | "query" = "body") =>
	(req: Request, res: Response, next: NextFunction) => {
		const { error, value } = schema.validate(req[source] ?? {}, {
			abortEarly: true,
			stripUnknown: true,
		});
		if (error) {
			return sendResponse(
				res,
				400,
				"BAD REQUEST",
				error.details[0].message.replace(/"/g, ""),
			);
		}
		if (source === "body") req.body = value;
		else res.locals.query = value;
		return next();
	};

export const validId = (req: Request, res: Response, next: NextFunction) =>
	UUID.test(req.params.id)
		? next()
		: sendResponse(res, 400, "BAD REQUEST", "Invalid application id");

const userId = (req: ExpandedRequest) => String(req.user?.id);

export const submit = async (req: ExpandedRequest, res: Response) =>
	reply(res, await submitApplication(userId(req), req.body));

export const mine = async (req: ExpandedRequest, res: Response) =>
	reply(res, await getMyApplication(userId(req)));

export const cancelMine = async (req: ExpandedRequest, res: Response) =>
	reply(res, await cancelMyApplication(userId(req)));

export const list = async (_req: Request, res: Response) => {
	const { status, page, limit } = res.locals.query;
	return reply(res, await listApplications(status, page, limit));
};

export const approve = async (req: ExpandedRequest, res: Response) =>
	reply(
		res,
		await approveApplication(req.params.id, userId(req), req.body.note || null),
	);

export const reject = async (req: ExpandedRequest, res: Response) =>
	reply(
		res,
		await rejectApplication(req.params.id, userId(req), req.body.note),
	);
