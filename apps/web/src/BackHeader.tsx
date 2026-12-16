import { ArrowLeft } from 'lucide-react';
import { Brand } from './Brand';
import { Button } from './controls';
import './back-header.css';

/** Secondary pages keep a single route back to the current league or unsaved setup. */
export function BackHeader({ onBack, label = 'Back to league' }: { onBack: () => void; label?: string }) {
  return <header className="back-header">
    <div>
      <div className="wordmark on-dark"><Brand /></div>
      <Button variant="quiet" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" />{label}</Button>
    </div>
  </header>;
}
