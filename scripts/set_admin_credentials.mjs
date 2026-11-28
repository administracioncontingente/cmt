import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Ejecución bloqueada en producción. Define ALLOW_PROD_SEED=true explícitamente si corresponde.');
  }

  const seedPassword = process.env.SEED_ADMIN_PASSWORD?.trim();
  if (!seedPassword || seedPassword.length < 12) {
    throw new Error('Define SEED_ADMIN_PASSWORD (mínimo 12 caracteres) en el entorno antes de ejecutar este script.');
  }

  console.log('🔐 Configurando credenciales de administrador...');
  
  const hash = await bcrypt.hash(seedPassword, 12);
  
  // 1. admin@agsch.cl
  const adminAgsch = await prisma.user.upsert({
    where: { email: 'admin@agsch.cl' },
    update: {
      passwordHash: hash,
      role: 'ADMIN',
      name: 'Comisionado de Contingente',
    },
    create: {
      email: 'admin@agsch.cl',
      passwordHash: hash,
      role: 'ADMIN',
      name: 'Comisionado de Contingente',
    },
  });
  console.log('✓ Usuario admin@agsch.cl configurado');

  // 2. administracioncontingente@guiasyscoutschile.cl
  const adminInstitucional = await prisma.user.upsert({
    where: { email: 'administracioncontingente@guiasyscoutschile.cl' },
    update: {
      passwordHash: hash,
      role: 'ADMIN',
      name: 'Administración Contingente',
    },
    create: {
      email: 'administracioncontingente@guiasyscoutschile.cl',
      passwordHash: hash,
      role: 'ADMIN',
      name: 'Administración Contingente',
    },
  });
  console.log('✓ Usuario administracioncontingente@guiasyscoutschile.cl configurado');

  // 3. Test verification
  const isValid1 = await bcrypt.compare(seedPassword, adminAgsch.passwordHash);
  const isValid2 = await bcrypt.compare(seedPassword, adminInstitucional.passwordHash);
  console.log(`\nVerificación: admin@agsch.cl -> ${isValid1 ? 'OK' : 'FALLO'}`);
  console.log(`Verificación: administracioncontingente@guiasyscoutschile.cl -> ${isValid2 ? 'OK' : 'FALLO'}`);
}

main()
  .catch((e) => {
    console.error('Error al configurar credenciales:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
