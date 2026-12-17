import { ConfigService } from '@nestjs/config';
import { isSwaggerEnabled } from './swagger.config.js';

describe('isSwaggerEnabled', () => {
  const configWith = (values: Record<string, string | undefined>) =>
    ({
      get: (key: string) => values[key],
    }) as unknown as ConfigService;

  it('is enabled outside production by default', () => {
    expect(isSwaggerEnabled(configWith({ NODE_ENV: 'development' }))).toBe(
      true,
    );
    expect(isSwaggerEnabled(configWith({}))).toBe(true);
  });

  it('is disabled in production by default', () => {
    expect(isSwaggerEnabled(configWith({ NODE_ENV: 'production' }))).toBe(
      false,
    );
  });

  it('honours an explicit SWAGGER_ENABLED override', () => {
    expect(
      isSwaggerEnabled(
        configWith({ NODE_ENV: 'production', SWAGGER_ENABLED: 'true' }),
      ),
    ).toBe(true);
    expect(
      isSwaggerEnabled(
        configWith({ NODE_ENV: 'development', SWAGGER_ENABLED: 'false' }),
      ),
    ).toBe(false);
  });
});
