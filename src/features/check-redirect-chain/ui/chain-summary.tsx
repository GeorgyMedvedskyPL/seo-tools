import { useTranslation } from 'react-i18next';
import type { ChainResult, CheckRequestError } from 'entities/redirect-chain';
import styles from './redirect-chain-checker.module.scss';

type ChainSummaryProps = {
  result: ChainResult | null;
  requestError: CheckRequestError | null;
};

export function ChainSummary({ result, requestError }: ChainSummaryProps) {
  const { t } = useTranslation();

  if (requestError !== null) {
    return <p className={styles.error}>{t(`redirectChecker.requestErrors.${requestError}`)}</p>;
  }
  if (result === null) {
    return null;
  }
  if (result.outcome !== 'completed') {
    return (
      <p className={styles.error}>
        {t(`redirectChecker.outcomes.${result.outcome}`, {
          url: result.failedUrl ?? '',
          detail: result.detail ?? '',
        })}
      </p>
    );
  }

  const redirects = result.hops.length - 1;
  const finalHop = result.hops.at(-1);

  return (
    <>
      <p className={styles.summary}>
        {redirects === 0
          ? t('redirectChecker.summary.noRedirects', { status: finalHop?.status ?? '' })
          : t('redirectChecker.summary.redirects', {
              count: redirects,
              status: finalHop?.status ?? '',
              url: result.finalUrl ?? '',
            })}
      </p>
      {redirects > 1 && <p className={styles.hint}>{t('redirectChecker.summary.chainHint')}</p>}
    </>
  );
}
