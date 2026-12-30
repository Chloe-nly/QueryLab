"""Build a source-only ZIP. Never include runtime state or print flagged contents."""
import json
import re
import subprocess
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
REPO_ONLY = {'.gitignore', '.github/pull_request_template.md', 'package.json', 'package-lock.json'}
WORKFLOW = '.github/workflows/ci.yml'
SAFE = set("""
.editorconfig .gitattributes .githooks/pre-commit .nvmrc .prettierignore .prettierrc.json
CHANGELOG.md CONTRIBUTING.md README.en.md README.md SECURITY.md cli.js
docs/architecture.md docs/assets/architecture.svg docs/assets/querylab.svg
docs/experiments.md docs/guide.md public/app.js public/connection.js public/experience.js
public/icon.svg public/index.html public/research-ui.js public/studio.js public/style.css
scripts/check_docs.py scripts/compare.js scripts/release.py scripts/research.js server.js
src/benchmark.js src/db.js src/designer.js src/engine.js src/evolution.js src/memory.js
src/model-access.js src/program.js src/questions.js src/research-store.js src/research.js
src/store.js src/workload.js test/benchmark.test.js test/engine.test.js
test/evolution.test.js test/http.test.js test/local-run.test.js test/model-access.test.js
test/program.test.js test/research.test.js test/transfer.test.js
""".split()) | {'启动 QueryLab.command'} | REPO_ONLY
if (ROOT / WORKFLOW).exists():
    SAFE.add(WORKFLOW)
    REPO_ONLY.add(WORKFLOW)
SECRETS = [
    rb'(?i)\b(?:gh[pousr]_|github_pat_)[a-z0-9_]{20,}',
    rb'(?i)/(?:Users|home)/[^/\s]+/',
    rb'(?i)\bsk-[a-z0-9_-]{16,}',
    rb'(?i)\bBearer\s+[a-z0-9_.-]{16,}',
    rb'(?i)(?:api[_-]?key|access[_-]?token|client_secret|password)[\s"\x27]*[:=][\s"\x27]*[a-z0-9._-]{20,}',
    rb'-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----',
    rb'(?i)postgres(?:ql)?://[^:\s/]+:[^@\s]+@',
]

def check(name, data):
    if name not in SAFE:
        raise SystemExit("检查未通过：包含未列入发布清单的文件，请复核暂存区。")
    if any(re.search(pattern,data) for pattern in SECRETS):
        raise SystemExit(f"疑似凭据，请检查 {name}。未显示匹配内容。")

def git(*args):
    return subprocess.check_output(['git',*args],cwd=ROOT)

def main():
    sources={}
    for name in sorted(SAFE):
        file=ROOT/name
        if not file.is_file() or file.is_symlink() or file.resolve()!=file:
            raise SystemExit(f"缺少文件或存在链接：{name}")
        content=file.read_bytes()
        check(name,content)
        sources[name]=content
    pkg=json.loads(sources['package.json'])
    if set(pkg['files'])!=SAFE - REPO_ONLY:
        raise SystemExit("npm 发布清单与源文件清单不符")
    if (ROOT/'.git').exists():
        for path in git('ls-files','--cached','-z').split(b'\0'):
            if not path: continue
            name=path.decode()
            if name not in SAFE: check(name,b'')
            check(name,git('show',':'+name))
        print('Git 暂存文件通过检查。')
    else:
        print('此目录尚未初始化 Git，已检查发布清单。')
    print(f'{len(sources)} 个源文件通过检查。')
    if '--check' in sys.argv: return
    version=pkg['version']
    if not re.fullmatch(r'\d+\.\d+\.\d+',version): raise SystemExit('版本格式不正确')
    target=ROOT/'dist'/f'QueryLab-v{version}.zip'
    target.parent.mkdir(exist_ok=True)
    with ZipFile(target,'w',compression=ZIP_DEFLATED) as out:
        for name,content in sources.items():
            out.writestr('QueryLab/'+name,content)
            if name.endswith('.command') or name.startswith('.githooks/'):out.filelist[-1].external_attr=0o100755<<16
    with ZipFile(target) as out:
        assert not out.testzip()
        assert set(out.namelist())=={'QueryLab/'+name for name in SAFE}
    print(target.name)

if __name__=='__main__': main()
