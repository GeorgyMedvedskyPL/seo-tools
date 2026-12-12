import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { HopList } from 'entities/redirect-chain';
import { Button } from 'shared/ui/button';
import { TextField } from 'shared/ui/text-field';
import type { RedirectChainCheckerController } from '../model/use-check-redirect-chain';
import { ChainSummary } from './chain-summary';
import styles from './redirect-chain-checker.module.scss';

type RedirectChainCheckerProps = {
  checker: RedirectChainCheckerController;
};

export function RedirectChainChecker({ checker }: RedirectChainCheckerProps) {
  const { t } = useTranslation();
  const loading = checker.status === 'loading';
  const hops = checker.result?.hops ?? [];

  return (
    <section className={styles.root}>
      <h1 className={styles.title}>{t('redirectChecker.title')}</h1>
      <p className={styles.subtitle}>{t('redirectChecker.subtitle')}</p>

      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          void checker.check();
        }}
      >
        <div className={styles.field}>
          <TextField
            id="checkUrl"
            label={t('redirectChecker.urlLabel')}
            placeholder="https://example.com/page"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={checker.url}
            onChange={(event) => checker.setUrl(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={loading || checker.url.trim() === ''}>
          <Search size={16} aria-hidden="true" />
          {loading ? t('redirectChecker.checking') : t('redirectChecker.check')}
        </Button>
      </form>

      <div className={styles.result} aria-live="polite" aria-busy={loading}>
        <ChainSummary result={checker.result} requestError={checker.requestError} />
        {hops.length > 0 && <HopList hops={hops} />}
      </div>
    </section>
  );
}
