import { CornerDownRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getStatusKind } from '../lib/status-kind';
import type { StatusKind } from '../lib/status-kind';
import type { Hop } from '../model/types';
import styles from './hop-list.module.scss';

const STATUS_CLASS: Record<StatusKind, string> = {
  success: styles.success,
  redirect: styles.redirect,
  'client-error': styles.clientError,
  'server-error': styles.serverError,
  other: styles.other,
};

type HopListProps = {
  hops: Hop[];
};

export function HopList({ hops }: HopListProps) {
  const { t } = useTranslation();

  return (
    <ol className={styles.list}>
      {hops.map((hop, index) => (
        <li key={`${index}-${hop.url}`} className={styles.hop}>
          <span className={styles.index} aria-hidden="true">
            {index + 1}
          </span>
          <div className={styles.body}>
            <div className={styles.line}>
              <span className={`${styles.status} ${STATUS_CLASS[getStatusKind(hop.status)]}`}>
                {hop.status}
              </span>
              <span className={styles.url}>{hop.url}</span>
            </div>
            {hop.location !== null && (
              <div className={styles.location}>
                <CornerDownRight size={14} aria-hidden="true" />
                <span className={styles.locationLabel}>{t('redirectChain.locationLabel')}</span>
                <span className={styles.url}>{hop.location}</span>
              </div>
            )}
            <div className={styles.meta}>
              {hop.address !== null && (
                <span>{t('redirectChain.address', { address: hop.address })}</span>
              )}
              <span>{t('redirectChain.duration', { ms: hop.durationMs })}</span>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
