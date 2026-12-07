# Sources and licences

STAM is an unofficial Star Citizen fan tool. Star Citizen and related marks belong to Cloud Imperium Games. No affiliation or endorsement is implied.

- Three.js and OrbitControls: MIT; licence in vendor/THREE-LICENSE.txt.
- SuperCargo cargo-grid reference data: MIT; licence in vendor/SUPERCARGO-LICENSE.txt.
- Star Citizen Wiki API: public English location, ship and quantum-drive reference data. Source URLs and versions are recorded in the data files. https://api.star-citizen.wiki/
- The confirmed hauling allocation references in integration/log/manifest.mjs cite their public source URLs and game builds. They do not establish the player's current inventory.
- Optional browser OCR uses Tesseract.js (Apache-2.0) and its trained language models, fetched only when image recognition is used. https://github.com/naptha/tesseract.js
- The portable Windows package includes Node.js with its own runtime/LICENSE.
- Korean place and commodity names come first from the STAM fleet official Korean patch (STAM 함대 공식 한글패치, used with fleet permission). Only the names this tool needs are kept in data/stam-korean.json, joined to the English names through the game's shared localisation keys by scripts/import-stam-korean.mjs; the patch and the English game text are not redistributed. Names the patch does not cover are AI-authored from the English catalogue using data/ai-korean-lexicon.mjs. English canonical IDs and names remain the planning data.


## Introduction film and fan illustrations

The introduction uses AI-assisted fan illustrations and original synthesized music and effects. It does not include official promotional video footage, concept-art images, a redistributed ship model, or a third-party music recording. Star Citizen-related designs remain the property of Cloud Imperium Rights LLC / Ltd; no independent rights in that underlying IP are claimed. The hosting page contains the non-commercial fan-production notice.

Policies checked 2026-11-06:
- https://support.robertsspaceindustries.com/hc/en-us/articles/5422808416151-Fan-Film-and-Machinima-Policy
- https://support.robertsspaceindustries.com/hc/en-us/articles/360006895793-Star-Citizen-Fankit-and-Fandom-FAQ

The final scene artwork is created for this fan tool; source generation files and discarded concepts are not part of the public website bundle.

- SCMDB_DATA by KrovaxCode: public mission catalogue reference fields and base reward values, pinned to commit `937f66810a392aa5682b9615a1afbff20fe96e3f`, build `4.10.2-live.12913470`. https://github.com/KrovaxCode/SCMDB_DATA . Source/version and any unresolved SCMDB ambiguities are retained in `data/mission-details.json`; see `docs/MISSION-DATA-RECONCILIATION.md`. Game content belongs to its respective owners.

## Offline Korean speech recognition

The Windows Navigator package includes Alpha Cephei's Vosk runtime 0.3.38 and the small Korean 0.22 acoustic model (Apache License 2.0). Third-party runtime notices and license texts are in the package's `recognition-licenses` directory. The model and recognizer process microphone audio on the device. [Vosk](https://github.com/alphacep/vosk-api) · [Korean model](https://alphacephei.com/vosk/models)

The Vosk Windows runtime distribution includes GNU libstdc++ and libgcc (GPLv3 with GCC Runtime Library Exception) and mingw-w64 winpthreads. [GNU toolchain sources](https://gcc.gnu.org/git.html) · [winpthreads sources](https://github.com/mingw-w64/mingw-w64/tree/master/mingw-w64-libraries/winpthreads)

## Navigation media and voices

The navigation poster credits and original image links are in `apps/control-room/public/site-policy.html#credits`. Ruin Station (T00dled00), the ARGO RAFT cockpit (Jonrellim) and Seraphim Station (Hasgaha) are CC BY-SA 4.0, including our web-compressed and cropped versions. The official RSI Galaxy image and the underlying Star Citizen IP have separate terms. See [RSI's fan policy](https://support.robertsspaceindustries.com/hc/en-us/articles/360006895793-Star-Citizen-Fankit-and-Fandom-FAQ).

The Korean and English navigation reference voices were designed synthetically for STAM. The offline production tools use [Qwen3-TTS VoiceDesign](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign) and [Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base), both Apache-2.0. The distributed app uses [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) for dynamic lines. Its OpenRAIL-M model licence, including use restrictions, is in `voice/model/LICENSE` in the Windows package. The Korean and English joke selections have separate upstream notices in `app/desktop/voices/navigation-chatter-LICENSE.txt`.
