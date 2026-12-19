// Mutation feedback survives same-page validation, but never navigation or a
// confirmed session change. A setter captured before navigation cannot revive it.
export class RoleFeedback {
 private path='';
 private context='';
 private generation=0;
 private feedback:{generation:number;message:string}|null=null;
 private setCurrent=this.captureSetter();
 enter(path:string,context:string|null,loading:boolean){
  if(this.path!==path||!loading&&this.context!==(context??'')){
   this.generation++;this.feedback=null;this.path=path;this.setCurrent=this.captureSetter();
  }
  if(!loading){this.context=context??'';}
 }
 private captureSetter(){const generation=this.generation;return (message:string)=>{if(generation===this.generation){this.feedback={generation,message};}};}
 setter(){return this.setCurrent;}
 get(context:string|null){return context&&context===this.context?this.feedback?.message??'':'';}
}
