import { createDatabase } from '../src/config/database.js';
import { registerInput } from '../src/http/schemas.js';
import { hashPassword } from '../src/services/password.js';

const database = createDatabase();

try {
  const { name, email, password } = registerInput.parse({
    name: 'Администратор',
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  const passwordHash = await hashPassword(password);

  await database.$transaction(async (transaction) => {
    const user = await transaction.user.upsert({
      where: { email },
      update: {},
      create: { name, email, passwordHash, role: 'admin' },
    });
    if (user.role !== 'admin') {
      throw new Error('ADMIN_EMAIL уже принадлежит обычному пользователю.');
    }

    await transaction.category.createMany({
      data: [{ name: 'Горячие блюда' }, { name: 'Напитки' }, { name: 'Десерты' }],
      skipDuplicates: true,
    });
    await transaction.restaurantTable.createMany({
      data: [{ number: 1, seats: 2 }, { number: 2, seats: 4 }, { number: 3, seats: 6 }],
      skipDuplicates: true,
    });
  });
  console.log('Категории, столики и аккаунт администратора готовы.');
} finally {
  await database.$disconnect();
}
