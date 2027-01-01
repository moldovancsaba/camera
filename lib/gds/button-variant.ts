/**
 * The admin asks for buttons by meaning (`primary`, `secondary`, `danger`), names the design system's button does not know: it drew all three as the
 * solid main button, so Cancel, Delete and Save looked alike (reviews E-08 and P-17). Library names pass through unchanged.
 */
export function resolveButtonVariant<T extends { variant?: unknown; color?: unknown }>(props: T): T & { 'data-tone'?: 'danger' } {
  if (props.variant === 'primary') return { ...props, variant: 'filled' };
  if (props.variant === 'secondary') return { ...props, variant: 'default' };
  if (props.variant === 'danger') return { ...props, variant: 'outline', color: props.color ?? 'red', 'data-tone': 'danger' };
  return props;
}
