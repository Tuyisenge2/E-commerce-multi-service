import { Response } from "express";
import database_models from "../database/config/db.config";
import { generateAccessToken } from "../helpers/security.helpers";
import { ExpandedRequest } from "../middlewares/auth";
import { sendResponse } from "../utils/http.exception";

/**
 * Re-issues the caller's access token with their CURRENT role from the database.
 * Used after a seller application is approved: the old token still says BUYER.
 * The new token is created first and the old one is blacklisted afterwards, so
 * the caller is never left without a working token.
 */
export const refreshToken = async (req: ExpandedRequest, res: Response) => {
	const oldToken = req.headers.authorization?.split(" ")[1];
	const user = await database_models.User.findByPk(String(req.user?.id), {
		include: [
			{ model: database_models.role, as: "Roles", attributes: ["roleName"] },
		],
	});
	if (!user || !oldToken) {
		return sendResponse(res, 401, "UNAUTHORIZED", "Please login to continue");
	}
	if (!user.isActive) {
		return sendResponse(res, 403, "FORBIDDEN", "Your account is disabled");
	}

	const role = (user.get("Roles") as { roleName?: string } | null)?.roleName;
	if (!role) {
		return sendResponse(res, 500, "SERVER ERROR", "Your account has no role");
	}

	const token = generateAccessToken({
		id: user.id,
		role,
		...(user.isPasswordExpired ? { isPasswordExpired: true } : {}),
	});
	await database_models.Blacklist.create({ token: oldToken });

	return sendResponse(res, 200, "SUCCESS", "Token refreshed", { token, role });
};
