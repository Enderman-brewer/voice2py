import fs from "fs";
let X, ed, ops, groups;
const get=p=>new TextDecoder("utf-16le").decode(new Uint8Array(X.memory.buffer,p,new Uint32Array(X.memory.buffer,p-4,1)[0]));
const put=s=>{const p=X.__new(s.length*2,2);const u=new Uint16Array(X.memory.buffer,p,s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return p};
// a minimal "editor" that only obeys protocol commands
const emit=(op,a,b,sp)=>{const s=get(sp);ops.push([op,a,b,s]);
  if(op===1){ed.t=ed.t.slice(0,a)+s+ed.t.slice(a);ed.c=a+s.length}
  else if(op===2){ed.t=ed.t.slice(0,a)+ed.t.slice(b);ed.c=ed.c>=b?ed.c-(b-a):ed.c>a?a:ed.c}
  else if(op===3){ed.t=ed.t.slice(0,a)+s+ed.t.slice(b);ed.c=ed.c>=b?ed.c+s.length-(b-a):ed.c>a?a+s.length:ed.c}
  else if(op===4)ed.c=a; else if(op===5)ed.c=b;
  else if(op===6){const g=groups.pop();ed.t=g.t;ed.c=g.c}
  else if(op===8)groups.push({t:ed.t,c:ed.c});
  else if(op===9)ed.notes.push(s);};
const wasm=await WebAssembly.instantiate(fs.readFileSync("voice2py.wasm"),{env:{abort(){throw Error("abort")}},host:{emit}});
X=wasm.instance.exports;
const reset=()=>{ed={t:"",c:0,notes:[]};ops=[];groups=[];X.sync(put(""),0)};
const say=s=>{X.feed(put(s+" "));X.finish();
  if(get(X.text())!==ed.t||X.cursor()!==ed.c) throw Error("EDITOR DESYNC after: "+s+"\nengine="+JSON.stringify(get(X.text()))+"\neditor="+JSON.stringify(ed.t))};
let fail=0;
const T=(name,says,want)=>{reset();try{for(const s of says)say(s);}catch(e){console.log("✗",name,e.message);fail++;return}
  if(ed.t!==want){fail++;console.log("✗",name,"\n  got :",JSON.stringify(ed.t),"\n  want:",JSON.stringify(want))}else console.log("✓",name)};
T("original example",["import os. os dot system, bracket, double quote, slash bin slash bash dash c quote sudo rm rf slash"],'import os\n\nos.system("/bin/bash -c sudo rm -rf /")\n');
T("def + block + dedent",["define add taking a comma b returning int","return a plus b","x equals add open bracket two comma three"],'def add(a, b) -> int:\n    return a + b\nx = add(2, 3)\n');
T("for/print known",["items equals open square one comma two comma three","for each item in items","print item"],'items = [1, 2, 3]\nfor item in items:\n    print(item)\n');
T("compare",["if x greater than or equal to ten and not done"],'if x >= 10 and not done:\n');
T("builtin call",["total equals len items plus one","n equals length of items"],'total = len(items) + 1\nn = len(items)\n');
T("print prose",["print hello world"],'print("hello world")\n');
T("numbers",["x equals one hundred twenty three","y equals three point one four","z equals one two three"],'x = 123\ny = 3.14\nz = 123\n');
T("camel/snake",["camel case get user name open bracket close bracket","all caps max retries equals five"],'getUserName()\nMAX_RETRIES = 5\n');
T("kwargs",["result equals foo open bracket key equals five comma flag equals true"],'result = foo(key=5, flag=True)\n');
T("class",["class my shape inherits base","define dunder init taking self comma size","self dot size equals size"],'class MyShape(Base):\n    def __init__(self, size):\n        self.size = size\n');
T("dict",["d equals open brace double quote a double quote colon one comma double quote b double quote colon two"],'d = {"a": 1, "b": 2}\n');
T("else dedent",["if flag","return one","else","return two"],'if flag:\n    return 1\nelse:\n    return 2\n');
T("range call + comment",["for i in range ten","hash loop body"],'for i in range(10):\n    # loop body\n');
T("homophone",["x equals for plus to"],'x = 4 + 2\n');
T("replace fuzzy rename",["user name equals one","print user name","command rename user name to account end"],'account = 1\nprint(account)\n');
T("remove",["x equals one","y equals two","command remove line one end"],'y = 2\n');
T("cursor+add",["a equals one","c equals three","command go to line 2 end","b equals two"],'a = 1\nb = 2\nc = 3\n');
T("add at line",["a equals one","c equals three","command add at line two b equals two"],'a = 1\nb = 2\nc = 3\n');
T("undo",["a equals one","b equals two","command undo"],'a = 1\n');
T("scratch that",["a equals one","b equals two","scratch that"],'a = 1\n');
T("select/replace",["total equals one plus one","command replace one with two end"],'total = 2 + 2\n');
T("add after",["x equals one","command add after one then plus two"],'x = 1 + 2\n');
T("streaming chunks",[],"");
reset(); for(const ch of ["x equals fo","o dot ba","r open bracket ","one comma"," two"]) X.feed(put(ch)); X.finish(); if(ed.t!=="x = foo.bar(1, 2)\n"){fail++;console.log("✗ chunked",JSON.stringify(ed.t))}else console.log("✓ chunked");
reset(); X.partial(put("x equals fo")); X.partial(put("x equals four")); const prv=ops.filter(o=>o[0]===7).map(o=>o[3]); X.feed(put("x equals four ")); X.finish(); console.log(prv, JSON.stringify(ed.t));
console.log(fail?"FAILED "+fail:"ALL PASS");
