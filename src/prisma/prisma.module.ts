import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service.js';

// Registered once in AppModule. Being global lets feature modules inject
// PrismaService without re-importing this module or creating extra clients.
@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
