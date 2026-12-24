importScripts('/runtime/pyodide.js');
let loadPromise = null;

// 常驻 Worker：Pyodide 与 NumPy 只加载一次；超时或手动停止时由页面销毁并重建本 Worker。
const RUNNER = `
import json, math, io, contextlib, traceback
scope = {}
class LimitedOutput(io.TextIOBase):
    def __init__(self): self.value = ''
    def write(self, text):
        self.value += text[:max(0, 10000-len(self.value))]
        return len(text)
    def flush(self): pass
capture = LimitedOutput()
def close(a,b):
    if isinstance(a,(list,tuple)) and isinstance(b,list):
        return len(a)==len(b) and all(close(x,y) for x,y in zip(a,b))
    if isinstance(a,(int,float)) and isinstance(b,(int,float)):
        return math.isfinite(a) and abs(a-b)<=0.0001
    return a==b
results=[]
error=''
with contextlib.redirect_stdout(capture), contextlib.redirect_stderr(capture):
    try:
        exec(compile(source_text, '<练习>', 'exec'), scope)
        for case in json.loads(test_text):
            try:
                actual=scope['solve'](*case['args'])
                results.append({'ok':bool(close(actual,case['expected'])), 'actual':repr(actual)[:800], 'expected':repr(case['expected'])[:800]})
            except Exception as ex:
                results.append({'ok':False,'actual':str(ex)[:800],'expected':repr(case['expected'])[:800]})
    except BaseException:
        error=traceback.format_exc(limit=4)
json.dumps({'output':capture.value,'results':results,'error':error}, ensure_ascii=False)
`;

onmessage = async ({ data }) => {
  const { id, source, tests } = data;
  try {
    if (!loadPromise) {
      loadPromise = (async () => {
        const py = await loadPyodide({ indexURL: '/runtime/' });
        await py.loadPackage('numpy');
        return py;
      })();
    }
    const py = await loadPromise;
    postMessage({ id, ready: true });
    py.globals.set('source_text', source);
    py.globals.set('test_text', JSON.stringify(tests || []));
    const result = await py.runPythonAsync(RUNNER);
    postMessage({ id, result: JSON.parse(result) });
  } catch (e) {
    loadPromise = null;
    postMessage({ id, error: String(e) });
  }
};
