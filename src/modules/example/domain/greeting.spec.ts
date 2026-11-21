import { greeting } from './greeting';

describe('greeting', () => {
  it('greets by name', () => {
    expect(greeting('مينا')).toBe('Peace be with you, مينا');
  });

  it('falls back when the name is blank', () => {
    expect(greeting('   ')).toBe('Peace be with you');
  });
});
