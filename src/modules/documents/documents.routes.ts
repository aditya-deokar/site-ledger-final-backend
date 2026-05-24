import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi'
import type { AuthContext } from '../../types/auth.js'
import { requireJwt } from '../../middlewares/jwt.js'
import {
  confirmDocumentUploadSchema,
  documentModelSchema,
  getPresignedUrlSchema,
  presignedUrlResponseSchema,
} from './documents.schema.js'
import {
  confirmDocumentUpload,
  deleteDocument,
  getDocumentsByEntity,
  requestPresignedPostForDocument,
  QuotaExceededError,
} from './documents.service.js'
import { errorResponseSchema } from '../employees/employees.schema.js'
import { resolveDocumentUrl } from '../../services/s3-upload.service.js'

export const globalDocumentRoutes = new OpenAPIHono<AuthContext>()

globalDocumentRoutes.use('*', requireJwt)

globalDocumentRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/presign',
    tags: ['Documents'],
    summary: 'Request presigned S3 POST URL',
    request: {
      body: {
        content: { 'application/json': { schema: getPresignedUrlSchema } },
      },
    },
    responses: {
      200: { content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: presignedUrlResponseSchema }) } }, description: 'Success' },
      402: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Quota Exceeded' },
      500: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Server Error' },
    },
  }),
  async (c) => {
    try {
      const auth = c.get('auth')
      const body = c.req.valid('json')

      const extMatch = body.fileName.match(/(\.[a-zA-Z0-9]+)$/)
      const extension = extMatch ? extMatch[1].toLowerCase() : ''

      const presignedData = await requestPresignedPostForDocument(auth.userId, extension)
      return c.json({ ok: true as const, data: presignedData }, 200)
    } catch (err: any) {
      console.error('Presign URL Error:', err)
      if (err instanceof QuotaExceededError) {
        return c.json({ ok: false as const, error: err.message }, 402)
      }
      // Provide more specific error message
      const errorMessage = err.message || 'Failed to generate presigned URL'
      return c.json({ ok: false as const, error: errorMessage }, 500)
    }
  }
)

globalDocumentRoutes.openapi(
  createRoute({
    method: 'post',
    path: '/',
    tags: ['Documents'],
    summary: 'Confirm a document upload and save to DB',
    request: {
      body: {
        content: { 'application/json': { schema: confirmDocumentUploadSchema } },
      },
    },
    responses: {
      200: { content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: documentModelSchema }) } }, description: 'Created' },
      400: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Validation Error' },
      402: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Quota Exceeded' },
    },
  }),
  async (c) => {
    try {
      const auth = c.get('auth')
      const body = c.req.valid('json')
      const requestOrigin = new URL(c.req.url).origin

      // Check if this is a mock upload (from development mode)
      const isMockUpload = body.__mock === true

      const doc = await confirmDocumentUpload({
        ...body,
        uploadedById: auth.userId,
        __mock: isMockUpload
      })

      return c.json({
        ok: true as const,
        data: {
          id: doc.id,
          documentName: doc.documentName,
          fileUrl: resolveDocumentUrl(doc.fileUrl, requestOrigin) ?? doc.fileUrl,
          fileSizeBytes: doc.fileSizeBytes,
          mimeType: doc.mimeType,
          uploadedById: doc.uploadedById,
          createdAt: doc.createdAt.toISOString()
        }
      }, 200)
    } catch (err: any) {
      if (err instanceof QuotaExceededError) {
        return c.json({ ok: false as const, error: err.message }, 402)
      }
      return c.json({ ok: false as const, error: err.message }, 400)
    }
  }
)

globalDocumentRoutes.openapi(
  createRoute({
    method: 'get',
    path: '/{entityType}/{entityId}',
    tags: ['Documents'],
    summary: 'Get documents for a specific entity',
    request: {
      params: z.object({
        entityType: z.enum(['site', 'flat', 'customer', 'company', 'vendor', 'employee']),
        entityId: z.string(),
      }),
    },
    responses: {
      200: {
        content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: z.array(documentModelSchema) }) } },
        description: 'Success',
      },
      500: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Server Error' },
    },
  }),
  async (c) => {
    try {
      const { entityType, entityId } = c.req.valid('param')
      const requestOrigin = new URL(c.req.url).origin
      const docs = await getDocumentsByEntity(entityType, entityId)
      return c.json({
        ok: true as const,
        data: docs.map(d => ({
          id: d.id,
          documentName: d.documentName,
          fileUrl: resolveDocumentUrl(d.fileUrl, requestOrigin) ?? d.fileUrl,
          fileSizeBytes: d.fileSizeBytes,
          mimeType: d.mimeType,
          uploadedById: d.uploadedById,
          createdAt: d.createdAt.toISOString(),
        }))
      }, 200)
    } catch (err: any) {
      console.error('Get documents error:', err)
      const errorMessage = err.message || 'Failed to fetch documents'
      return c.json({ ok: false as const, error: errorMessage }, 500)
    }
  }
)

globalDocumentRoutes.openapi(
  createRoute({
    method: 'delete',
    path: '/{id}',
    tags: ['Documents'],
    summary: 'Delete a document',
    request: {
      params: z.object({ id: z.string() }),
    },
    responses: {
      200: { content: { 'application/json': { schema: z.object({ ok: z.literal(true), data: z.object({ success: z.boolean() }) }) } }, description: 'Success' },
      400: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Bad Request' },
      403: { content: { 'application/json': { schema: errorResponseSchema } }, description: 'Forbidden' },
    },
  }),
  async (c) => {
    try {
      const auth = c.get('auth')
      const { id } = c.req.valid('param')
      const isSuperAdmin = false
      await deleteDocument(id, auth.userId, isSuperAdmin)
      return c.json({ ok: true as const, data: { success: true } }, 200)
    } catch (err: any) {
      return c.json({ ok: false as const, error: err.message }, err.message === 'Forbidden' ? 403 : 400)
    }
  }
)
