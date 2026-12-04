import { Transaction } from "sequelize";
import database_models, {
	sequelizeConnection,
} from "../database/config/db.config";
import {
	SellerApplication,
	SellerApplicationStatus,
} from "../database/models/sellerApplication";
import { sendEmail } from "../helpers/nodemailer";
import HTML_TEMPLATE from "../utils/mail-template";

/** A result the controller turns straight into an HTTP response. */
export type ServiceResult<T = unknown> =
	| { ok: true; status: number; message: string; data?: T }
	| { ok: false; status: number; message: string };

const fail = (status: number, message: string): ServiceResult => ({
	ok: false,
	status,
	message,
});

/** The only status changes allowed. Anything else is refused with a 409. */
const TRANSITIONS: Record<SellerApplicationStatus, SellerApplicationStatus[]> =
	{
		pending: ["approved", "rejected", "cancelled"],
		approved: [],
		rejected: [],
		cancelled: [],
	};
const canMove = (from: SellerApplicationStatus, to: SellerApplicationStatus) =>
	TRANSITIONS[from].includes(to);

const applicantFields = ["id", "firstName", "lastName", "email"];

const frontendUrl = () =>
	(process.env.FRONTEND_URL ?? "http://localhost:5173")
		.split(",")[0]
		.trim()
		.replace(/\/$/, "");

const roleNameOf = async (roleId: string, transaction?: Transaction) => {
	const role = await database_models.role.findByPk(roleId, { transaction });
	return role?.get("roleName") as string | undefined;
};

/** Emails must never break or roll back a decision, so failures are only logged. */
const notify = async (
	to: string,
	subject: string,
	title: string,
	text: string,
) => {
	try {
		await sendEmail({ to, subject, html: HTML_TEMPLATE(text, title) });
	} catch (error) {
		console.warn(
			`[user-service] seller application email to ${to} failed: ${(error as Error).message}`,
		);
	}
};

export interface ApplicationInput {
	storeName: string;
	phone: string;
	description: string;
}

export const submitApplication = async (
	userId: string,
	input: ApplicationInput,
): Promise<ServiceResult> => {
	const user = await database_models.User.findByPk(userId);
	if (!user) return fail(404, "User not found");
	const role = await roleNameOf(user.role);
	if (role === "SELLER") return fail(409, "You are already a seller");
	if (role !== "BUYER") {
		return fail(403, "Only buyers can apply to become a seller");
	}

	const open = await SellerApplication.findOne({
		where: { userId, status: "pending" },
	});
	if (open) return fail(409, "You already have an application under review");

	try {
		const application = await SellerApplication.create({
			userId,
			storeName: input.storeName.trim(),
			phone: input.phone.trim(),
			description: input.description.trim(),
			submittedAt: new Date(),
		});
		return {
			ok: true,
			status: 201,
			message: "Application submitted. We'll email you when it's reviewed.",
			data: application,
		};
	} catch (error) {
		// Two submits at once: the unique index stops the second one.
		if ((error as Error).name === "SequelizeUniqueConstraintError") {
			return fail(409, "You already have an application under review");
		}
		throw error;
	}
};

export const getMyApplication = async (
	userId: string,
): Promise<ServiceResult> => {
	const user = await database_models.User.findByPk(userId);
	if (!user) return fail(404, "User not found");
	const application = await SellerApplication.findOne({
		where: { userId },
		order: [["submittedAt", "DESC"]],
	});
	return {
		ok: true,
		status: 200,
		message: application ? "Your latest application" : "No application yet",
		data: { application, currentRole: await roleNameOf(user.role) },
	};
};

export const cancelMyApplication = async (
	userId: string,
): Promise<ServiceResult> => {
	const application = await SellerApplication.findOne({
		where: { userId, status: "pending" },
	});
	if (!application) return fail(404, "You have no application under review");
	await application.update({ status: "cancelled" });
	return {
		ok: true,
		status: 200,
		message: "Application cancelled",
		data: application,
	};
};

export const listApplications = async (
	status: SellerApplicationStatus,
	page: number,
	limit: number,
): Promise<ServiceResult> => {
	const { rows, count } = await SellerApplication.findAndCountAll({
		where: { status },
		include: [
			{
				model: database_models.User,
				as: "applicant",
				attributes: applicantFields,
			},
		],
		order: [["submittedAt", status === "pending" ? "ASC" : "DESC"]],
		limit,
		offset: (page - 1) * limit,
	});
	return {
		ok: true,
		status: 200,
		message: "Seller applications",
		data: { items: rows, total: count, page, limit },
	};
};

/** Lock the row, check the move is allowed, apply it. Runs inside a transaction. */
const decide = async (
	id: string,
	to: "approved" | "rejected",
	adminId: string,
	note: string | null,
) =>
	sequelizeConnection.transaction(async (transaction) => {
		const application = await SellerApplication.findByPk(id, {
			transaction,
			lock: transaction.LOCK.UPDATE,
		});
		if (!application) return fail(404, "Application not found");
		if (!canMove(application.status, to)) {
			return fail(409, `This application is already ${application.status}`);
		}

		if (to === "approved") {
			const sellerRole = await database_models.role.findOne({
				where: { roleName: "SELLER" },
				transaction,
			});
			if (!sellerRole) {
				return fail(500, "The SELLER role is missing; seed the roles first");
			}
			await database_models.User.update(
				{ role: sellerRole.get("id") as string },
				{ where: { id: application.userId }, transaction },
			);
		}

		await application.update(
			{
				status: to,
				reviewedBy: adminId,
				reviewNote: note,
				reviewedAt: new Date(),
			},
			{ transaction },
		);
		return {
			ok: true as const,
			status: 200,
			message: `Application ${to}`,
			data: application,
		};
	});

export const approveApplication = async (
	id: string,
	adminId: string,
	note: string | null,
): Promise<ServiceResult> => {
	const result = await decide(id, "approved", adminId, note);
	if (result.ok) {
		const user = await database_models.User.findByPk(
			(result.data as SellerApplication).userId,
		);
		if (user) {
			await notify(
				user.email,
				"Your seller application was approved",
				"Welcome aboard, seller!",
				`<p>Hi ${escapeHtml(user.firstName ?? "")},</p>
				 <p>Your application to sell on ShopTrove has been approved. You can still shop as before,
				 and now you can list your own products.</p>
				 <p><a href="${frontendUrl()}/dashboard">Open your seller dashboard</a></p>`,
			);
		}
	}
	return result;
};

export const rejectApplication = async (
	id: string,
	adminId: string,
	note: string,
): Promise<ServiceResult> => {
	const result = await decide(id, "rejected", adminId, note);
	if (result.ok) {
		const user = await database_models.User.findByPk(
			(result.data as SellerApplication).userId,
		);
		if (user) {
			await notify(
				user.email,
				"Update on your seller application",
				"Your application wasn't approved",
				`<p>Hi ${escapeHtml(user.firstName ?? "")},</p>
				 <p>We couldn't approve your application to sell on ShopTrove.</p>
				 <p><strong>Reason:</strong> ${escapeHtml(note)}</p>
				 <p>You're welcome to <a href="${frontendUrl()}/account/become-seller">apply again</a>.</p>`,
			);
		}
	}
	return result;
};

const escapeHtml = (value: string) =>
	value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
