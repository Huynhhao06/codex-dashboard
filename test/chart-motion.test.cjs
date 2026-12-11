const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('chart refresh and resize preserve geometry without replay; tab entry reveals once and only success/error are painted',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../ui/desktop.js'),'utf8').split('function drawChart(')[1].split('\nasync function range')[0];let time=100,callback,clip,colors=[],dashes=[],lines=[],selection=[];
 const context={setLineDash(v){dashes.push(v);},fillRect(...v){selection=v;},scale(){},clearRect(){},beginPath(){},moveTo(x,y){lines.push([x,y]);},lineTo(x,y){lines.push([x,y]);},stroke(){},save(){},rect(x,y,w){clip=w;},clip(){},bezierCurveTo(){},closePath(){},fill(){colors.push(this.fillStyle);},restore(){}};
 const sandbox={chartData:{series:{success:Array(60).fill(3),error:Array(60).fill(1),unknown:Array(60).fill(100)}},chartFrame:0,chartAnimationStart:null,chartHover:null,chosenPoint:null,chartTime:String,devicePixelRatio:1,performance:{now:()=>time},matchMedia:()=>({matches:false}),cancelAnimationFrame(){},requestAnimationFrame:fn=>{callback=fn;return 1;},$:()=>({getContext:()=>context,getBoundingClientRect:()=>({width:600,height:200})})};
 vm.createContext(sandbox);vm.runInContext('function drawChart('+source,sandbox);
 sandbox.drawChart(true);callback(100);assert.equal(clip,0);time=940;callback(time);assert.equal(clip,600);assert.equal(sandbox.chartAnimationStart,null);
 colors=[];time=15000;sandbox.drawChart(false);callback(time);assert.equal(clip,600);assert.deepEqual(colors,['#5294ff','#facc00']);
 sandbox.chartHover=12;sandbox.drawChart(false);callback(time);assert.equal(clip,600);assert.deepEqual(Array.from(dashes.at(-1)),[4,4]);assert.deepEqual(lines.slice(-2),[[125,10],[125,197]]);
 sandbox.chosenPoint={slot:12,from:0};sandbox.chartData.from=0;sandbox.drawChart(false);callback(time);assert.deepEqual(selection,[120,10,10,187]);sandbox.chartHover=null;sandbox.chosenPoint=null;
 sandbox.drawChart(true);callback(time);assert.equal(clip,0);time+=420;sandbox.drawChart(false);callback(time);assert(clip>0&&clip<600);
});
