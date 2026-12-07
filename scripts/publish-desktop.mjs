// Run only in the package workflow after the Windows EXE smoke test succeeds.
import {checkedDesktopArtifacts} from './desktop-artifacts.mjs';
import {readFile,writeFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';
if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='limmin3-sudo/stam-freight-control'||(!/^refs\/heads\/(?:feature|rebuild)\//.test(process.env.GITHUB_REF||'')&&!(process.env.GITHUB_WORKFLOW==='Publish verified Windows companion'&&process.env.GITHUB_REF==='refs/heads/integration/freight-division-20261113')))throw Error('publish-context');
const release=JSON.parse((await readFile('dist/desktop-release.json','utf8')).replace(/^\uFEFF/,''));
const version=JSON.parse(await readFile('desktop/version.json','utf8')).version;
if(release.version!==version||!/^app\.\d+\.\d+\.\d+(?:-preview\.\d+)?$/.test(version))throw Error('version-mismatch');
const history=JSON.parse(await readFile('data/desktop-release-history.json','utf8'));
const notes=history.find(entry=>entry.id===version);
if(!notes?.changes?.length||!notes.en?.changes?.length)throw Error('Missing Korean or English app release notes for '+version);
const assets=await checkedDesktopArtifacts(release);
if(process.env.GITHUB_WORKFLOW==='Publish verified Windows companion'){const evidence=JSON.parse(await readFile('dist/promotion-evidence.json','utf8'));if(evidence.source!=='3ddc89bf8c62f6cb68b63b59d19b63a1035f727b'||JSON.stringify(evidence.release)!==JSON.stringify(release))throw Error('promotion-evidence-mismatch');}
const body=`STAM 네비게이션은 비행 안내, 미션 경로, 무역 시세를 한 화면에서 제공하는 Windows 앱입니다. 설치 EXE를 실행하면 시작 메뉴에서 STAM Navigation을 열 수 있습니다. 휴대용 ZIP은 전체 압축을 풀고 STAM.exe를 실행하세요.

- Game.log를 자동으로 찾습니다. 다른 설치 경로를 사용하면 설정에서 파일을 선택할 수 있습니다.
- 앱에서 미션·경로, 관제, 무역 시세를 전환할 수 있습니다. 게임 오버레이는 원하는 위치로 옮기고 하단바, 미니맵, 요약 표시 중 하나를 선택할 수 있습니다.
- 함선·장소·물품 이름과 한국어·영어 아재개그는 STAM 녹음으로 재생합니다. 변동하는 수량·가격과 음원이 없는 답변은 내장 음성 엔진이 읽습니다.
- 기본 음성 입력은 열린 마이크입니다. 설정에서 입력 장치를 선택하거나 한 번 눌러 말하기로 전환할 수 있습니다.
- 창을 닫으면 트레이에서 로그 수신을 계속합니다. 앱 아이콘을 다시 클릭하면 실행 중인 창이 열립니다.
- Windows 10/11 x64용이며 코드 서명은 없습니다.

[미션콘솔](https://limmin3-sudo.github.io/stam-freight-control/#/mission?lang=ko)

Windows 패키지 검사와 포함 런타임 검증을 통과했습니다. 실제 게임 검증을 완료했다는 뜻은 아닙니다.
검사: https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}
소스: ${process.env.GITHUB_SHA}
ZIP SHA-256: ${release.sha256}
${release.installer?'설치 EXE SHA-256: '+release.installer.sha256+'\n':''}
파일별 체크섬은 PACKAGE.json, 출처·라이선스는 app/THIRD-PARTY-NOTICES.md·app/desktop/fonts/·runtime/LICENSE에 있습니다.
`;
const preview=await readFile('dist/launcher-preview.png');
const blob=JSON.parse(execFileSync('gh',['api','repos/'+process.env.GITHUB_REPOSITORY+'/git/blobs','--input','-'],{input:JSON.stringify({encoding:'base64',content:preview.toString('base64')}),encoding:'utf8'}));
if(!/^[a-f0-9]{40}$/.test(blob.sha))throw Error('launcher-image-blob');
release.launcherBlobSha=blob.sha;
release.launcherSha256=createHash('sha256').update(preview).digest('hex');
await writeFile('dist/desktop-release.json',JSON.stringify(release,null,2));
await writeFile('dist/RELEASE-NOTES.md',body);
// No --clobber: an existing version is immutable and must not be silently replaced.
execFileSync('gh',['release','create',version,...assets,'dist/SHA256SUMS.txt','dist/desktop-release.json','dist/launcher-preview.png','dist/launcher-preview-en.png','--repo',process.env.GITHUB_REPOSITORY,'--target',process.env.GITHUB_SHA,'--prerelease','--title','STAM 네비게이션 · Windows x64','--notes-file','dist/RELEASE-NOTES.md'],{stdio:'inherit'});

console.log('STAM_RELEASE_METADATA '+JSON.stringify(release));
