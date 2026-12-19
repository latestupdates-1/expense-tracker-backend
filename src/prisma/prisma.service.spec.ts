import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  const databaseUrl =
    'postgresql://user:password@localhost:5432/expense_tracker?schema=public';
  let configService: { getOrThrow: ReturnType<typeof vi.fn> };
  let service: PrismaService;

  beforeEach(() => {
    configService = { getOrThrow: vi.fn().mockReturnValue(databaseUrl) };
    service = new PrismaService(configService as unknown as ConfigService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads DATABASE_URL through ConfigService', () => {
    expect(configService.getOrThrow).toHaveBeenCalledWith('DATABASE_URL');
  });

  it('connects during module initialization', async () => {
    const connect = vi.spyOn(service, '$connect').mockResolvedValue(undefined);

    await service.onModuleInit();

    expect(connect).toHaveBeenCalledTimes(1);
  });

  it('disconnects during module shutdown', async () => {
    const disconnect = vi
      .spyOn(service, '$disconnect')
      .mockResolvedValue(undefined);

    await service.onModuleDestroy();

    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
