import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import styles from "./PathPrefix.module.css";

export type PathSegment = { key: string; label: string; to?: string };

/**
 * Small "A / B /" line shown above a screen title, so every screen says where it sits
 * (folders above a folder or paper, parent pages above a note). Nothing when there is no parent.
 */
export function PathPrefix({ segments }: { segments: PathSegment[] }) {
  if (segments.length === 0) return null;
  return (
    <nav className={`${styles.trail} ${styles.prefix}`} aria-label="場所">
      {segments.map((segment, index) => (
        <span key={segment.key} className={styles.segmentWrap}>
          {index > 0 && (
            <span className={styles.sep} aria-hidden="true">
              /
            </span>
          )}
          {segment.to ? (
            <Link to={segment.to} className={styles.ancestor} title={segment.label}>
              {segment.label}
            </Link>
          ) : (
            <span className={styles.ancestor} title={segment.label}>
              {segment.label}
            </span>
          )}
        </span>
      ))}
      <span className={styles.sep} aria-hidden="true">
        /
      </span>
    </nav>
  );
}

/** A screen title with its path line above it. */
export function TitleWithPath({
  segments,
  className,
  children,
}: {
  segments: PathSegment[];
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className ? `${styles.titleStack} ${className}` : styles.titleStack}>
      <PathPrefix segments={segments} />
      {children}
    </div>
  );
}
