/** Shared light logo using the team's supplied artwork and lettering. */
export default function BrandLogo({ size = 'regular', className = '' }: {
  size?: 'regular' | 'compact' | 'small'; className?: string;
}) {
  return <span className={`safezone-logo safezone-logo-${size} ${className}`}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/brand/safezone-logo-light.svg" alt="SafeZone" width={420} height={105} draggable={false}/>
  </span>;
}
