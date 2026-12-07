import type {Locale} from './navigation';
import './header-language.css';

export function HeaderLanguage({locale,onChange}:{locale:Locale;onChange:(locale:Locale)=>void}){
  return <label className="space-language stam-header-language">
    <span aria-hidden="true">Language <span className="language-chevron">⌄</span></span>
    <select aria-label="Language" value={locale} onChange={e=>onChange(e.target.value as Locale)}>
      <option value="ko">한국어</option><option value="mix">한영</option><option value="en">English</option>
    </select>
  </label>;
}
