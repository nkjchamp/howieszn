import { createContext, useContext, useLayoutEffect, useRef, type ComponentPropsWithRef, type ReactNode } from 'react';

import type { Position } from '@howieszn/domain';
import { X } from 'lucide-react';

const variants = {
  primary: 'hz-btn-primary',
  secondary: '',
  quiet: 'hz-btn-ghost',
  danger: 'hz-btn-error',
  accent: 'hz-btn-accent',
};

type ButtonProps = ComponentPropsWithRef<'button'> & { variant?: keyof typeof variants };

export function Button({ variant = 'secondary', className = '', type = 'button', ...props }: ButtonProps) {
  return <button {...props} type={type} className={['hz-btn', variants[variant], 'button', variant, className].filter(Boolean).join(' ')} />;
}

export function PositionBadge({ position }: { position: Position }) {
  return <span className={`position pos-${position.toLowerCase()}`}>{position}</span>;
}

interface PanelProps { title?: ReactNode; accessory?: ReactNode; children: ReactNode; className?: string }

export function Panel({ title, accessory, children, className = '' }: PanelProps) {
  return <section className={`panel ${className}`}>
    {title && <div className="panel-heading"><h2>{title}</h2>{accessory}</div>}
    {children}
  </section>;
}

export const RecoveryContext = createContext({ uncertain: false, pending: false, confirmed: 0, confirm: () => {} });
interface ModalProps {
  title: string; children: ReactNode; onClose: () => void; className?: string;
  closeLabel?: string; onKeyDown?: ComponentPropsWithRef<'dialog'>['onKeyDown'];
}
export function Modal({ title, children, onClose, className = '', closeLabel, onKeyDown }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const recovery = useContext(RecoveryContext), initialConfirmation = useRef(recovery.confirmed);
  useLayoutEffect(() => {
    const element = ref.current!;
    element.showModal();
    // Repeated Escape presses can issue a non-cancelable native dismissal.
    // If the parent kept this dialog mounted (e.g. to confirm discarding
    // unsaved edits), restore it. Intentional unmounts remove the listener.
    let forcedClose = false;
    const cancel = (event: Event) => {
      forcedClose = !event.cancelable;
      event.preventDefault();
      closeRef.current();
    };
    const restore = () => {
      if (forcedClose && element.isConnected && !element.open) element.showModal();
      forcedClose = false;
    };
    element.addEventListener('cancel', cancel);
    element.addEventListener('close', restore);
    return () => {
      element.removeEventListener('cancel', cancel);
      element.removeEventListener('close', restore);
      element.close();
    };
  }, []);
  return <dialog ref={ref} className={`modal ${className}`} aria-label={title} onKeyDown={onKeyDown}>
    <div className="modal-heading">
      <h2>{title}</h2>
      <button type="button" className="icon-button" aria-label={closeLabel ?? `Close ${title}`} onClick={onClose}>
        {closeLabel ?? <X size={19} aria-hidden="true" />}
      </button>
    </div>
    {recovery.uncertain ? <div className="modal-recovery" role="alert">
      <b>The previous action is not confirmed.</b>
      <p>Your edits are preserved. Confirm its saved result before making another change.</p>
      <Button variant="primary" disabled={recovery.pending} onClick={recovery.confirm}>
        {recovery.pending ? 'Confirming…' : 'Confirm previous action'}
      </Button>
    </div> : recovery.confirmed > initialConfirmation.current ?
      <div className="modal-recovery resolved" role="status">Previous action confirmed. Review the latest saved state before submitting again.</div> : null}
    {children}
  </dialog>;
}
