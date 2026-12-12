import { AppHeader } from 'widgets/app-header';
import { RedirectChainChecker, useCheckRedirectChain } from 'features/check-redirect-chain';
import styles from './redirect-checker-page.module.scss';

export function RedirectCheckerPage() {
  const checker = useCheckRedirectChain();

  return (
    <div className={styles.page}>
      <AppHeader />
      <main className={styles.main}>
        <RedirectChainChecker checker={checker} />
      </main>
    </div>
  );
}
