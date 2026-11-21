import { ValidateBy, ValidationOptions } from 'class-validator';
import { isArabicName } from '../domain/normalize';

/** Names are written in Arabic letters only (design section 7). */
export function IsArabicName(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isArabicName',
      validator: {
        validate: (value: unknown) => typeof value === 'string' && isArabicName(value),
        defaultMessage: (args) => `${args?.property ?? 'name'} must be written in Arabic letters`,
      },
    },
    options,
  );
}
