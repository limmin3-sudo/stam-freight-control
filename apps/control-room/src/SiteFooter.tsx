import type {Locale} from './navigation';
import './site-footer.css';

export function SiteFooter({locale}: {locale: Locale}) {
  const en = locale === 'en';
  const policy = en ? './site-policy-en.html' : './site-policy.html';
  return <footer className="stam-site-footer">
    <nav aria-label={en ? 'Site information' : '사이트 정보'}>
      <a href={`#/service?lang=${locale}&section=manual`}>{en ? 'User guide' : '이용안내'}</a>
      <a href={policy + '#privacy'}>{en ? 'Privacy policy' : '개인정보 처리방침'}</a>
      <a href={policy + '#credits'}>{en ? 'Image credits' : '저작권·사진 출처'}</a>
      <a href={policy + '#contact'}>{en ? 'Contact' : '운영자 문의'}</a>
    </nav>
    <p>{en ? 'STAM is an independent, unofficial Star Citizen fan site.' : 'STAM은 Cloud Imperium과 독립적으로 운영하는 스타시티즌 비공식 팬 사이트입니다.'} <a href="https://robertsspaceindustries.com/">{en ? 'Official Star Citizen site' : '스타시티즌 공식 사이트'} ↗</a></p>
  </footer>;
}
