import { useLayoutEffect, type ReactNode } from 'react';
import { InterfaceLocaleSelect } from '../../localization/InterfaceLocaleSelect';
import { ClarityLanguageChoice } from '../ClarityLanguageChoice';
import { ClarityMark } from '../ClarityMark';
import { useInterfacePreference } from '../InterfacePreferenceProvider';
import '../clarity-tokens.css';
import '../clarity-frame.css';
import '../components/clarity-components.css';
import './clarity-entry.css';

/**
 * A Clarity screen shown outside the frame: before sign-in, while access is
 * checked, during an invitation and in the ChatGPT callback window. The root
 * carries the frame's scope class for the tokens and base components, and
 * `clarity-page` instead of the frame's layout.
 */
export function ClarityPage({
  children,
  kind = 'standard',
}: Readonly<{
  children: ReactNode;
  kind?: 'standard' | 'welcome' | 'invitation';
}>) {
  const { claimLanguageControl } = useInterfacePreference();
  useLayoutEffect(() => claimLanguageControl(), [claimLanguageControl]);
  return (
    <main className={`clarity-frame clarity-page clarity-page--${kind}`}>
      {kind === 'invitation' && <InterfaceLocaleSelect />}
      <div className="clarity-page-card">
        <p className="clarity-page-brand">
          <ClarityMark />
          {kind === 'standard' && <span>PRISMA-PRIM Suite</span>}
        </p>
        {children}
        {kind !== 'invitation' && (
          <div className="clarity-page-language">
            <ClarityLanguageChoice />
          </div>
        )}
      </div>
    </main>
  );
}
