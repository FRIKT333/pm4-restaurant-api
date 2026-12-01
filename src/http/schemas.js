import { z } from 'zod';

const positiveInt = z.number().int().min(1).max(2_147_483_647);
const email = z.email().max(254).transform((value) => value.toLowerCase());
export const passwordInput = z.string().min(8).max(128);

export const registerInput = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email,
  password: passwordInput,
});

export const loginInput = z.strictObject({
  email,
  password: passwordInput,
});

export const idInput = z.object({
  id: z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(positiveInt),
});

const dishFields = z.strictObject({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(1000),
  categoryId: positiveInt,
  price: z.string().regex(/^(?:0|[1-9]\d{0,7})\.\d{2}$/)
    .refine((price) => price !== '0.00', 'Цена должна быть больше нуля.'),
  isAvailable: z.boolean(),
});

export const createDishInput = dishFields.extend({
  isAvailable: z.boolean().default(true),
});

export const updateDishInput = dishFields.partial().refine(
  (value) => Object.keys(value).length > 0,
  'Передай хотя бы одно поле для изменения.',
);

const orderItemInput = z.strictObject({
  dishId: positiveInt,
  quantity: positiveInt,
});

export const createOrderInput = z.strictObject({
  tableId: positiveInt,
  items: z.array(orderItemInput).min(1).max(100).refine(
    (items) => new Set(items.map((item) => item.dishId)).size === items.length,
    'Блюда внутри одного заказа должны быть уникальными.',
  ),
});

export const changeStatusInput = z.strictObject({
  status: z.enum(['PREPARING', 'COMPLETED', 'CANCELLED']),
});
