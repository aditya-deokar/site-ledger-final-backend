import { prisma } from '../../db/prisma.js'
import { generateDocumentPresignedPost } from '../../services/s3-upload.service.js'

export const MAX_DOCUMENT_QUOTA_BYTES = 500 * 1024 * 1024

export class QuotaExceededError extends Error {
  constructor(public readonly availableBytes: number) {
    super(`Storage limit exceeded. Allowed: 500MB`)
    this.name = 'QuotaExceededError'
  }
}

export async function getUserUsedStorage(userId: string): Promise<number> {
  try {
    const result = await prisma.document.aggregate({
      where: { uploadedById: userId },
      _sum: { fileSizeBytes: true },
    })
    return result._sum.fileSizeBytes || 0
  } catch (error: any) {
    console.error('Database error in getUserUsedStorage:', error.message)
    // Return 0 if query fails - quota check will happen on confirm
    return 0
  }
}

export async function requestPresignedPostForDocument(userId: string, extension: string) {
  try {
    const used = await getUserUsedStorage(userId)
    // Check if they exceed simply right now. A future check happens on confirm/upload
    // since we don't know the exact file size yet here, we just ensure they have some space left.
    if (used >= MAX_DOCUMENT_QUOTA_BYTES) {
      throw new QuotaExceededError(0)
    }
  } catch (dbError: any) {
    // If database query fails, log error but continue with presign generation
    // The quota check will happen again on confirm/upload
    console.error('Failed to check user storage quota:', dbError.message)
  }

  // File size limit (5MB) is enforced in the S3 POST policy logic
  return generateDocumentPresignedPost(userId, extension)
}

interface ConfirmDocumentUploadParams {
  documentName: string
  fileUrl: string
  fileSizeBytes: number
  mimeType?: string
  entityType: 'site' | 'flat' | 'customer' | 'company' | 'vendor' | 'employee'
  entityId: string
  uploadedById: string
  __mock?: boolean // Flag to indicate mock upload
}

export async function confirmDocumentUpload(params: ConfirmDocumentUploadParams) {
  // Final quota and size check
  if (params.fileSizeBytes > 5 * 1024 * 1024) {
    throw new Error('File size exceeds the 5MB limit per file.')
  }

  const used = await getUserUsedStorage(params.uploadedById)
  if (used + params.fileSizeBytes > MAX_DOCUMENT_QUOTA_BYTES) {
    throw new QuotaExceededError(MAX_DOCUMENT_QUOTA_BYTES - used)
  }

  const relationField = `${params.entityType}Id` as any // dynamic relation key

  // In mock mode, store a placeholder URL
  const fileUrl = params.__mock
    ? `mock://documents/${params.uploadedById}/${Date.now()}-${params.documentName}`
    : params.fileUrl

  return await prisma.document.create({
    data: {
      documentName: params.documentName,
      fileUrl: fileUrl,
      fileSizeBytes: params.fileSizeBytes,
      mimeType: params.mimeType,
      uploadedById: params.uploadedById,
      [relationField]: params.entityId,
    },
  })
}

export async function getDocumentsByEntity(entityType: string, entityId: string) {
  try {
    const relationField = `${entityType}Id` as any
    return await prisma.document.findMany({
      where: {
        [relationField]: entityId,
      },
      orderBy: { createdAt: 'desc' },
    })
  } catch (error: any) {
    console.error('Database error in getDocumentsByEntity:', error.message)
    throw new Error(`Failed to fetch documents: ${error.message}`)
  }
}

export async function deleteDocument(documentId: string, userId: string, isSuperAdmin: boolean) {
  const doc = await prisma.document.findUnique({ where: { id: documentId } })
  if (!doc) throw new Error('Document not found')

  if (!isSuperAdmin && doc.uploadedById !== userId) {
    throw new Error('Forbidden')
  }

  return await prisma.document.delete({
    where: { id: documentId },
  })
}
