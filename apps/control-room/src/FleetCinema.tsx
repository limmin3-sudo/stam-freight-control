import {useState} from 'react';
import {FilmScreen} from './FilmScreen';
import {firstDeparture, fleetIntroduction, legacyFleetIntroduction} from './film-screenings';
import './fleet-cinema.css';

const programme = [fleetIntroduction, firstDeparture, legacyFleetIntroduction];

export function FleetCinema({english}: {english: boolean}) {
  const [playingFilm, setPlayingFilm] = useState<string>();
  const lang = english ? 1 : 0;

  return <div className="cinema-library">
    {programme.map(screening => <article className="space-cinema" key={screening.video}>
      <h2>{screening.title[lang]}</h2>
      <FilmScreen screening={screening} english={english} cinema
        active={playingFilm === screening.video} onPlay={() => setPlayingFilm(screening.video)} />
      <div className="space-cinema-caption">
        <p>{screening.length[lang]}</p>
        <a href={english&&screening.englishVideo||screening.video} download={screening.downloadName}>{english ? (screening.englishAudio?'Original MP4 · Korean audio':'Download MP4') : 'MP4 다운로드'}</a>
        {english&&screening.englishAudio&&<a href={screening.englishAudio} download="STAM-Introduction-English.m4a">English soundtrack</a>}
      </div>
    </article>)}
  </div>;
}
