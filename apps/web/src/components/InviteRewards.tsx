import React, { useState } from 'react';
import { Modal } from './Modal';
import { Icon, type IconName } from './Icon';
import { Avatar } from './Profile';
import { avatarUrl } from '../lib/profile';
import { inviteLink } from '../lib/referral';
import { whatsAppLink, type Invite, type InviteFriend } from '../lib/invite';

const g = (n: number) => `${Math.round(n).toLocaleString('en-US')} G$`;
const friends = (n: number) => `${n} friend${n === 1 ? '' : 's'}`;

const DUNE_A = 'M0 80 C80 30 150 20 195 50 S310 130 390 80 C470 30 540 20 585 50 S700 130 780 80 L780 200 L0 200 Z';
const DUNE_B = 'M0 60 C65 40 130 30 195 45 S325 80 390 60 C455 40 520 30 585 45 S715 80 780 60 L780 200 L0 200 Z';

/** One of the profile pictures people choose in GoodCash */
const Face: React.FC<{ n: number; x: number; y: number; r: number }> = ({ n, x, y, r }) => (
  <g transform={`translate(${x} ${y})`}>
    <circle r={r} fill="#fff" />
    <clipPath id={`gc-inv-${n}-${r}`}><circle r={r - 3} /></clipPath>
    <image href={avatarUrl(n)} x={3 - r} y={3 - r} width={2 * r - 6} height={2 * r - 6} clipPath={`url(#gc-inv-${n}-${r})`} />
  </g>
);
const Coin: React.FC<{ x: number; y: number; r: number }> = ({ x, y, r }) => (
  <g transform={`translate(${x} ${y}) scale(${r / 60})`}>
    <circle cx="5" cy="5" r="60" fill="#d9b850" />
    <circle r="60" fill="#fff1bf" />
    <circle r="49" fill="none" stroke="#e6cb70" strokeWidth="4" />
    <text textAnchor="middle" y="15" fontFamily="Manrope, sans-serif" fontWeight="800" fontSize="42" letterSpacing="-2" fill="#5b39a9">G$</text>
  </g>
);
const Scene = () => (
  <svg className="gc-inv__scene" viewBox="0 0 390 176" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
    <g fill="none" stroke="#bcaef9" strokeWidth="3" strokeLinecap="round" strokeDasharray="0 9">
      <path d="M74 62Q120 26 160 66" /><path d="M316 58Q270 26 232 66" /><path d="M52 132Q104 140 146 108" /><path d="M340 130Q290 140 246 108" />
    </g>
    <Coin x={195} y={86} r={58} />
    <Face n={5} x={66} y={58} r={29} /><Face n={3} x={324} y={54} r={29} /><Face n={2} x={44} y={134} r={23} /><Face n={9} x={346} y={132} r={23} />
  </svg>
);
const Dunes = () => (
  <svg className="gc-inv__dunes" viewBox="0 0 780 200" preserveAspectRatio="none" aria-hidden="true"><path d={DUNE_A} fill="#7145d2" /><path d={DUNE_B} fill="#8463e8" /></svg>
);

/** The friend's picture, with one part of the ring for each day claimed */
const Ring: React.FC<{ friend: InviteFriend; need: number }> = ({ friend, need }) => {
  const around = 2 * Math.PI * 23.5;
  const part = around / need;
  return (
    <span className="gc-inv__ring" aria-hidden="true">
      <svg viewBox="0 0 52 52" width="52" height="52">
        {friend.done
          ? <circle cx="26" cy="26" r="23.5" fill="none" stroke="#0b6b3f" strokeWidth="4" />
          : Array.from({ length: need }, (_, i) => (
            <circle key={i} cx="26" cy="26" r="23.5" fill="none" stroke={i < friend.days ? '#7145d2' : '#ddd6fd'} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${part - 10} ${around}`} transform={`rotate(${(360 / need) * i - 90 + 12} 26 26)`} />
          ))}
      </svg>
      <Avatar index={friend.avatar} size={40} />
      {friend.done && <b><Icon name="check" size={13} /></b>}
    </span>
  );
};

const StepRow: React.FC<{ icon: IconName; end?: boolean; children: React.ReactNode }> = ({ icon, end, children }) => (
  <li className={end ? 'is-end' : undefined}><i aria-hidden="true"><Icon name={icon} size={18} /></i><span>{children}</span></li>
);

/** Invite friends while rewards run, and after they run out (board draft 6). Shown only when the server says so. */
export const InviteRewards: React.FC<{ wallet: string; invite: Invite; onClose: () => void; open?: (url: string) => void }> = ({ wallet, invite, onClose, open = (url) => void window.open(url, '_blank', 'noopener,noreferrer') }) => {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const link = inviteLink(wallet);
  const over = invite.state === 'over';
  const reward = g(invite.rewardG);
  const has = invite.friends.length > 0;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied('yes');
      setTimeout(() => setCopied('no'), 2500);
    } catch {
      setCopied('failed'); // the link is shown instead, to copy by hand
    }
  };
  const share = () => open(whatsAppLink(over
    ? `Get free G$ every day and cash it out to your bank with GoodCash. Start with my link: ${link}`
    : `Claim free G$ for ${invite.need} days on GoodCash and get a bonus for your first cash out to your bank. Start with my link: ${link}`));
  const remind = (f: InviteFriend) => open(whatsAppLink(f.days < invite.need
    ? `Remember to claim your free G$ on GoodCash today. ${invite.need} days gets you a bonus: https://goodcash.xyz`
    : 'Your GoodCash bonus is ready. Join us and add your bank to get it: https://goodcash.xyz'));

  return (
    <Modal label="Invite friends" title="Invite friends" onClose={onClose} z={70} footer={
      <div className="gc-inv__foot">
        <button type="button" className="gc-btn gc-hit" onClick={share}><Icon name="send" size={20} />Share on WhatsApp</button>
        <button type="button" className="gc-btn gc-btn--white gc-hit" onClick={() => void copy()} aria-live="polite">{copied === 'yes' ? 'Copied' : 'Copy link'}</button>
        {copied === 'failed' && <span className="gc-inv__link">{link}</span>}
      </div>
    }>
      {has || over ? (
        <div className="gc-inv__hero gc-inv__hero--earn">
          <div>
            <span>You earned</span>
            <strong>{g(invite.earnedG)}</strong>
            <span>{over ? `from ${friends(invite.done)}` : `${friends(invite.done)} done, ${invite.waiting} on the way`}</span>
          </div>
          <svg viewBox="0 0 128 120" width="128" height="120" aria-hidden="true"><Coin x={62} y={56} r={44} /><Face n={invite.friends[0]?.avatar ?? 5} x={24} y={90} r={23} /><Face n={invite.friends[1]?.avatar ?? 3} x={102} y={92} r={23.01} /></svg>
          <Dunes />
        </div>
      ) : (
        <div className="gc-inv__hero"><h3>Bring a friend.<br />Get {reward}.</h3><Scene /><Dunes /></div>
      )}
      <div className="gc-inv__in">
        {over && (
          <div className="gc-inv__over">
            <b>Rewards have run out</b>
            <span>{invite.waiting > 0 ? 'Friends who already joined still count. Your link still works.' : has ? 'Thank you for inviting your friends. What you earned is yours, and your link still works.' : 'Your link still works.'}</span>
          </div>
        )}
        {!invite.verified && <div className="gc-inv__over"><span>Verify with GoodDollar so your friends can count for you.</span></div>}
        {has && (
          <ul className="gc-inv__list">
            {invite.friends.map((f, i) => (
              <li key={i}>
                <Ring friend={f} need={invite.need} />
                <span className="gc-inv__who">
                  <b>{f.name ? `@${f.name}` : 'Your friend'}</b>
                  <span>{f.done ? 'Got their bonus' : f.days < invite.need ? `${f.days} of ${invite.need} days claimed` : 'Now join us and add a bank'}</span>
                </span>
                {f.done
                  ? <span className={`gc-bonusrow__tag gc-bonusrow__tag--${f.paid ? 'paid' : 'wait'}`}>{f.paid ? `+${reward}` : 'Processing'}</span>
                  : <button type="button" className="gc-inv__remind gc-hit" aria-label={`Remind ${f.name ? `@${f.name}` : 'your friend'}`} onClick={() => remind(f)}>Remind</button>}
              </li>
            ))}
          </ul>
        )}
        {has && !over && <p className="gc-fb__fine">Get {reward} for each friend who gets their bonus, while rewards last.</p>}
        {!has && !over && (<>
          <div className="gc-inv__split"><div><span>Your friend gets</span><b>A cash out bonus</b></div><div><span>You get</span><b>{reward}</b></div></div>
          <ol className="gc-inv__path">
            <StepRow icon="send">Share your link with a new friend</StepRow>
            <StepRow icon="coins">They claim free G$ for {invite.need} days</StepRow>
            <StepRow icon="bank">They join us and add their bank</StepRow>
            <StepRow icon="check" end>They get their bonus, you get {reward}</StepRow>
          </ol>
          <p className="gc-fb__fine">Free. Invite as many as you like, while rewards last.</p>
        </>)}
      </div>
    </Modal>
  );
};
