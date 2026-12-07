import { z } from 'zod';
import { ValidationError } from './errors.js';

export function validate<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));
    throw new ValidationError(details[0]?.message ?? 'Invalid input', details);
  }
  return result.data;
}

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(200)
  .regex(/[a-zA-Z]/, 'Password must contain a letter')
  .regex(/[0-9]/, 'Password must contain a number');
export const nameSchema = z.string().trim().min(1, 'Name is required').max(120);

export const registerSchema = z.object({
  name: nameSchema,
  accountName: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(200),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(10),
  password: passwordSchema,
});

export const verifyEmailSchema = z.object({ token: z.string().min(10) });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

export const websiteCreateSchema = z.object({
  name: z.string().trim().min(1, 'Website name is required').max(120),
  url: z.string().trim().min(1, 'URL is required').max(2048),
  intervalMinutes: z.number().int().min(1).max(1440).optional(),
  clientId: z.string().uuid().nullable().optional(),
  enabled: z.boolean().optional(),
});

export const websiteUpdateSchema = websiteCreateSchema.partial().extend({
  timeoutMs: z.number().int().min(2000).max(30000).optional(),
  expectedStatusMin: z.number().int().min(100).max(599).optional(),
  expectedStatusMax: z.number().int().min(100).max(599).optional(),
});

export const clientSchema = z.object({
  name: z.string().trim().min(1, 'Client name is required').max(120),
  company: z.string().trim().max(120).nullable().optional(),
  contactName: z.string().trim().max(120).nullable().optional(),
  email: z.union([emailSchema, z.literal(''), z.null()]).optional(),
  phone: z.string().trim().max(40).nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
});

export const statusPageSchema = z.object({
  title: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(60)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes'),
  description: z.string().max(500).nullable().optional(),
  isPublic: z.boolean().optional(),
  password: z.string().min(8).max(200).nullable().optional(),
  accentColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Use a hex colour such as #10b981')
    .optional(),
  logoUrl: z.union([z.string().url(), z.literal(''), z.null()]).optional(),
  theme: z.enum(['dark', 'light']).optional(),
  websiteIds: z.array(z.string().uuid()).max(200).optional(),
});

export const notificationPrefsSchema = z.object({
  emailEnabled: z.boolean().optional(),
  downtime: z.boolean().optional(),
  recovery: z.boolean().optional(),
  ssl: z.boolean().optional(),
  domain: z.boolean().optional(),
  reports: z.boolean().optional(),
});

export const accountUpdateSchema = z.object({
  name: nameSchema.optional(),
  accountName: nameSchema.optional(),
});
