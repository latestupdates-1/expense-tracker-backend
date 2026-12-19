import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { CurrentUserResponseDto } from '../auth/dto/current-user-response.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { ResponseMessage } from '../common/decorators/response-message.decorator.js';
import {
  ApiStandardErrors,
  ApiSuccessResponse,
} from '../common/swagger/api-responses.js';
import { SWAGGER_COOKIE_AUTH } from '../config/swagger.config.js';
import { DateFormat } from '../generated/prisma/client.js';
import { CompleteOnboardingDto } from './dto/complete-onboarding.dto.js';
import { UpdatePreferencesDto } from './dto/update-preferences.dto.js';
import { UsersService } from './users.service.js';

const USER_EXAMPLE = {
  id: '6f1c2d3e-4b5a-4c7d-8e9f-0a1b2c3d4e5f',
  name: 'Ngabo Oreste',
  email: 'oreste@example.com',
  currency: 'RWF',
  countryCode: 'RW',
  dateFormat: DateFormat.DD_MM_YYYY,
  onboardingCompleted: true,
};

@ApiTags('Users')
@ApiCookieAuth(SWAGGER_COOKIE_AUTH)
@UseGuards(JwtAuthGuard)
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Patch('me/preferences')
  @ResponseMessage('Preferences updated successfully')
  @ApiOperation({
    summary: "Update the authenticated user's financial preferences",
    description:
      'Updates only the supplied fields. Used to persist preferences during onboarding and later from Settings. Updating the currency never converts existing transaction amounts.',
  })
  @ApiBody({ type: UpdatePreferencesDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: CurrentUserResponseDto,
    message: 'Preferences updated successfully',
    example: { user: USER_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 403, 500)
  updatePreferences(
    @CurrentUser('id') userId: string,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.usersService.updatePreferences(userId, dto);
  }
}

@ApiTags('Onboarding')
@ApiCookieAuth(SWAGGER_COOKIE_AUTH)
@UseGuards(JwtAuthGuard)
@Controller('onboarding')
export class OnboardingController {
  constructor(private readonly usersService: UsersService) {}

  @Post('complete')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Onboarding completed successfully')
  @ApiOperation({
    summary: 'Complete onboarding and save financial preferences',
    description:
      'Atomically saves the required currency, optional country/region and date format, deletes any deselected categories owned by the user, and marks onboarding as completed.',
  })
  @ApiBody({ type: CompleteOnboardingDto })
  @ApiSuccessResponse({
    status: HttpStatus.OK,
    type: CurrentUserResponseDto,
    message: 'Onboarding completed successfully',
    example: { user: USER_EXAMPLE },
  })
  @ApiStandardErrors(400, 401, 403, 500)
  complete(
    @CurrentUser('id') userId: string,
    @Body() dto: CompleteOnboardingDto,
  ) {
    return this.usersService.completeOnboarding(userId, dto);
  }
}
