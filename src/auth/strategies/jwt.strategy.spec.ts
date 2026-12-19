import type { ConfigService } from '@nestjs/config';
import { DateFormat } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { JwtStrategy } from './jwt.strategy.js';

describe('JwtStrategy', () => {
  const user = {
    id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
    name: 'Ngabo Oreste',
    email: 'oreste@example.com',
    currency: 'RWF',
    countryCode: 'RW',
    dateFormat: DateFormat.DD_MM_YYYY,
    onboardingCompleted: true,
  };

  let prisma: { user: { findUnique: ReturnType<typeof vi.fn> } };
  let strategy: JwtStrategy;

  beforeEach(() => {
    prisma = { user: { findUnique: vi.fn() } };
    const config = {
      getOrThrow: vi
        .fn()
        .mockReturnValue('test-jwt-secret-with-at-least-32-characters'),
    } as unknown as ConfigService;
    strategy = new JwtStrategy(config, prisma as unknown as PrismaService);
  });

  it('loads the sanitized user identified by the sub claim', async () => {
    prisma.user.findUnique.mockResolvedValue(user);

    await expect(strategy.validate({ sub: user.id })).resolves.toEqual(user);
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: user.id },
      select: {
        id: true,
        name: true,
        email: true,
        currency: true,
        countryCode: true,
        dateFormat: true,
        onboardingCompleted: true,
      },
    });
  });

  it('rejects when the user no longer exists', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    await expect(strategy.validate({ sub: user.id })).rejects.toMatchObject({
      message: 'Authentication required',
      status: 401,
    });
  });

  it.each([
    ['a missing sub', undefined],
    ['a non-string sub', 123],
    ['a non-UUID sub', 'not-a-uuid'],
  ])('rejects %s without querying the database', async (_label, sub) => {
    await expect(
      strategy.validate({ sub } as unknown as { sub: string }),
    ).rejects.toMatchObject({
      message: 'Authentication required',
      status: 401,
    });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
  });
});
