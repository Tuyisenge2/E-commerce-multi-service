import { RequestHandler } from "express";
import multer from "multer";
import Joi from "joi";
import cloudinary from "./helpers/cloudinary";
import { productValidation } from "./validations/product.validation";

export const parseProductUpload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: 5 * 1024 * 1024, files: 8, fields: 20 },
	fileFilter: (_req, file, callback) => {
		if (
			!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
				file.mimetype,
			)
		) {
			return callback(
				Object.assign(new Error("Use JPEG, PNG, WebP or GIF images"), {
					status: 400,
				}),
			);
		}
		callback(null, true);
	},
}).array("images", 8);

const imageUrls = Joi.array().items(
	Joi.string().uri({ scheme: ["https", "http"] }),
);
const createSchema = productValidation.keys({
	discount: Joi.number().min(0).max(100).default(0),
	quantity: Joi.number().integer().min(0).required(),
	categoryId: Joi.string().guid().allow(null, "").optional(),
	categoryIds: Joi.array().items(Joi.string().guid()).optional(),
	// Images are optional; products without one show a placeholder.
	images: imageUrls.default([]),
});
const updateSchema = createSchema
	.fork(["name", "price", "quantity", "categoryId", "expiryDate"], (schema) =>
		schema.optional(),
	)
	// No defaults on update: omitted fields (including images) stay unchanged.
	.keys({ discount: Joi.number().min(0).max(100), images: imageUrls });

export const prepareProductImages =
	(updating = false): RequestHandler =>
	async (req, res, next) => {
		try {
			const files = (req.files ?? []) as Express.Multer.File[];
			const body = { ...req.body };
			delete body.sellerId;
			delete body.id;
			if (typeof body.images === "string") body.images = [body.images];
			const { error, value } = (
				updating ? updateSchema : createSchema
			).validate(body, { abortEarly: false });
			if (error) {
				res
					.status(400)
					.json({
						message: "Invalid product data",
						errors: error.details.map((item) => ({
							field: item.path.join("."),
							message: item.message,
						})),
					});
				return;
			}
			const existingImages: string[] = value.images ?? [];
			if (files.length + existingImages.length > 8) {
				res
					.status(400)
					.json({ message: "A product can have at most 8 images" });
				return;
			}
			if (files.length) {
				if (
					process.env.ENABLE_CLOUDINARY !== "true" ||
					!process.env.CLOUDINARY_CLOUD_NAME ||
					!process.env.CLOUDINARY_API_KEY ||
					!process.env.CLOUDINARY_API_SECRET
				) {
					res.status(503).json({ message: "Image uploads are not configured" });
					return;
				}
				const uploaded: string[] = [];
				try {
					for (const file of files) {
						const result = await cloudinary.uploader.upload(
							`data:${file.mimetype};base64,${file.buffer.toString("base64")}`,
							{
								folder: process.env.CLOUDINARY_FOLDER_NAME,
								resource_type: "image",
							},
						);
						uploaded.push(result.public_id);
						existingImages.push(result.secure_url);
					}
				} catch (uploadError) {
					const reason =
						(uploadError as { error?: { message?: string }; message?: string })
							?.error?.message ??
						(uploadError as Error)?.message ??
						"unknown error";
					console.error(`[catalog] Cloudinary upload failed: ${reason}`);
					await Promise.allSettled(
						uploaded.map((id) => cloudinary.uploader.destroy(id)),
					);
					res
						.status(502)
						.json({ message: "Image upload failed. Please try again." });
					return;
				}
				value.images = existingImages;
				res.locals.uploadedImageIds = uploaded;
			}
			req.body = value;
			next();
		} catch (error) {
			next(error);
		}
	};
