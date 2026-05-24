import { z } from '@hono/zod-openapi'

export const getPresignedUrlSchema = z.object({
  fileName: z.string().min(1, 'File name is required'),
})

export const confirmDocumentUploadSchema = z.object({
  documentName: z.string().min(1, 'Document name is required'),
  fileUrl: z.string().url('Valid file URL is required'),
  fileSizeBytes: z.number().int().positive('File size in bytes is required'),
  mimeType: z.string().optional(),
  entityType: z.enum(['site', 'flat', 'customer', 'company', 'vendor', 'employee']),
  entityId: z.string().min(1, 'Entity ID is required'),
  __mock: z.boolean().optional(), // Flag for development mode mock uploads
})

export const documentModelSchema = z.object({
  id: z.string(),
  documentName: z.string(),
  fileUrl: z.string(),
  fileSizeBytes: z.number(),
  mimeType: z.string().nullable().optional(),
  uploadedById: z.string().nullable().optional(),
  createdAt: z.string(),
})

export const presignedUrlResponseSchema = z.object({
  url: z.string(),
  fields: z.record(z.string()),
  publicUrl: z.string(),
  key: z.string(),
  __mock: z.boolean().optional(), // Flag for development mode mock uploads
})

export const maxQuotaErrorResponseSchema = z.object({
  error: z.literal('Quota Exceeded'),
  message: z.string()
})
