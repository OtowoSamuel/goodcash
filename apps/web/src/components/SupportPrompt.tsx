import React from 'react';
import { Icon } from './Icon';
import { Modal } from './Modal';

/** The small "Support GoodCash" pop-up (approved canvas, 4 Dec 2026): one line, Not now and Vote. */
export const SupportPrompt: React.FC<{ onVote: () => void; onNotNow: () => void }> = ({ onVote, onNotNow }) => (
  <Modal
    size="sm"
    label="Support GoodCash"
    title="Support GoodCash"
    onClose={onNotNow}
    z={65}
    icon={<Icon name="thumbsUp" size={26} />}
    footer={
      <>
        <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={onNotNow}>Not now</button>
        <button type="button" className="gc-btn gc-hit" onClick={onVote} autoFocus>Vote</button>
      </>
    }
  >
    <p className="gc-support__text">Support GoodCash by voting.</p>
  </Modal>
);
