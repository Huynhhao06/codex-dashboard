const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
test('chart refresh and resize preserve geometry without replay; tab entry reveals once and only success/error are painted',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../ui/desktop.js'),'utf8').split('function drawChart(')[1].split('\nasync function range')[0];let time=100,callback,clip,colors=[];
 const context={scale(){},clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},save(){},rect(x,y,w){clip=w;},clip(){},bezierCurveTo(){},closePath(){},fill(){colors.push(this.fillStyle);},restore(){}};
 const sandbox={chartData:{series:{success:Array(60).fill(3),error:Array(60).fill(1),unknown:Array(60).fill(100)}},chartFrame:0,chartAnimationStart:null,devicePixelRatio:1,performance:{now:()=>time},matchMedia:()=>({matches:false}),cancelAnimationFrame(){},requestAnimationFrame:fn=>{callback=fn;return 1;},$:()=>({getContext:()=>context,getBoundingClientRect:()=>({width:600,height:200})})};
 vm.createContext(sandbox);vm.runInContext('function drawChart('+source,sandbox);
 sandbox.drawChart(true);callback(100);assert.equal(clip,0);time=940;callback(time);assert.equal(clip,600);assert.equal(sandbox.chartAnimationStart,null);
 colors=[];time=15000;sandbox.drawChart(false);callback(time);assert.equal(clip,600);assert.deepEqual(colors,['#5294ff','#facc00']);
 sandbox.drawChart(true);callback(time);assert.equal(clip,0);time+=420;sandbox.drawChart(false);callback(time);assert(clip>0&&clip<600);
});
