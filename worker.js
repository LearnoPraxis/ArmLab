importScripts('/runtime/pyodide.js');
onmessage = async ({ data }) => {
  try {
    const py = await loadPyodide({ indexURL: '/runtime/' });
    await py.loadPackage('numpy');
    postMessage({ ready: true });
    py.globals.set('source_text', data.source);
    py.globals.set('test_text', JSON.stringify(data.tests || []));
    const result = await py.runPythonAsync(`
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
                results.append({'ok':False,'actual':str(ex)[:800], 'expected':repr(case['expected'])[:800]})
    except BaseException:
        error=traceback.format_exc(limit=4)
json.dumps({'output':capture.value,'results':results,'error':error}, ensure_ascii=False)
`);
    postMessage({ result: JSON.parse(result) });
  } catch (e) {
    postMessage({ error: String(e) });
  }
};
