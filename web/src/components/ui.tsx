import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Button({ variant = 'solid', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'solid' | 'outline' }) {
  const look = variant === 'solid' ? 'bg-ink text-white hover:bg-ink/90' : 'border border-line bg-white hover:border-ink';
  return (
    <button
      className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-40 ${look} ${className}`}
      {...props}
    />
  );
}

export function Card({ title, aside, children, className = '' }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-line bg-white p-5 sm:p-6 ${className}`}>
      {title && (
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-bold">{title}</h2>
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export const Skeleton = ({ className = '' }: { className?: string }) => (
  <span className={`block animate-pulse rounded bg-line motion-reduce:animate-none ${className}`} />
);
