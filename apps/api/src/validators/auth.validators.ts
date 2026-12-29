import { z } from 'zod';

const emailSchema = z
  .string({ required_error: 'Email is required.' })
  .trim()
  .toLowerCase()
  .min(3, 'Email is required.')
  .max(254, 'Email must be at most 254 characters.')
  .email('Please provide a valid email address.');

export const registerSchema = z.object({
  name: z
    .string({ required_error: 'Name is required.' })
    .trim()
    .min(1, 'Name cannot be empty.')
    .max(120, 'Name must be at most 120 characters.'),
  email: emailSchema,
  password: z
    .string({ required_error: 'Password is required.' })
    .min(8, 'Password must be at least 8 characters long.')
    .max(128, 'Password must be at most 128 characters.')
    .refine((val) => val.trim().length >= 8, 'Password cannot consist only of whitespace.'),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ required_error: 'Password is required.' })
    .min(1, 'Password is required.')
    .max(128, 'Password must be at most 128 characters.'),
});

export type RegisterBody = z.infer<typeof registerSchema>;
export type LoginBody = z.infer<typeof loginSchema>;
