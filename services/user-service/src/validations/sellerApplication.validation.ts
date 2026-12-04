import Joi from "joi";
import { SELLER_APPLICATION_STATUSES } from "../database/models/sellerApplication";

export const applicationSchema = Joi.object({
	storeName: Joi.string().trim().min(2).max(80).required().messages({
		"string.empty": "Store name is required",
		"string.min": "Store name must be at least 2 characters",
		"string.max": "Store name must be at most 80 characters",
		"any.required": "Store name is required",
	}),
	phone: Joi.string()
		.trim()
		.pattern(/^\+?\d{9,15}$/)
		.required()
		.messages({
			"string.empty": "Phone number is required",
			"string.pattern.base": "Enter a valid phone number, e.g. 0781234567 or +250781234567",
			"any.required": "Phone number is required",
		}),
	description: Joi.string().trim().min(20).max(500).required().messages({
		"string.empty": "Tell us what you plan to sell",
		"string.min": "Description must be at least 20 characters",
		"string.max": "Description must be at most 500 characters",
		"any.required": "Tell us what you plan to sell",
	}),
});

export const approveSchema = Joi.object({
	note: Joi.string().trim().max(500).allow("", null),
});

export const rejectSchema = Joi.object({
	note: Joi.string().trim().min(10).max(500).required().messages({
		"string.empty": "A reason is required to reject an application",
		"string.min": "Reason must be at least 10 characters",
		"any.required": "A reason is required to reject an application",
	}),
});

export const listQuerySchema = Joi.object({
	status: Joi.string()
		.valid(...SELLER_APPLICATION_STATUSES)
		.default("pending"),
	page: Joi.number().integer().min(1).default(1),
	limit: Joi.number().integer().min(1).max(50).default(20),
});
