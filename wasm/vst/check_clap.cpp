#include <cassert>
#include <cstdint>
#include <cstdio>
#include <cmath>
#include <algorithm>
#include <dlfcn.h>
using U=uint32_t;
struct Version{U a,b,c;};
struct Desc{Version v;const char *id,*name,*vendor,*url,*manual,*support,*version;};
struct Host{Version v;void*data;const char *name,*vendor,*url,*version;const void*(*ext)(const Host*,const char*);void(*restart)(const Host*);void(*process)(const Host*);void(*cb)(const Host*);};
struct Audio{float**ch;double**ch64;U count,latency;uint64_t mask;};
struct Inputs{void *ctx;U(*size)(const Inputs*);const void*(*get)(const Inputs*,U);};
struct Outputs{void *ctx;bool(*push)(const Outputs*,const void*);};
struct Process{int64_t time;U n;const void*transport;const Audio*in;Audio*out;U ni,no;const Inputs*inputs;const Outputs*outputs;};
struct Plugin;
using P=const Plugin*;
struct Plugin{const Desc *desc;void*data;bool(*init)(P);void(*destroy)(P);bool(*activate)(P,double,U,U);void(*deactivate)(P);bool(*start)(P);void(*stop)(P);void(*reset)(P);int32_t(*process)(P,const Process*);};
struct Factory{U(*count)(const Factory*);const Desc*(*desc)(const Factory*,U);P(*create)(const Factory*,const Host*,const char*);};
struct Entry{Version v;bool(*init)(const char*);void(*deinit)();const void*(*factory)(const char*);};
void noop(const Host*){}
int main(int argc,char**argv){
 assert(argc==2);void *so=dlopen(argv[1],RTLD_NOW);assert(so);
 auto e=(const Entry*)dlsym(so,"clap_entry");assert(e&&e->init(argv[1]));
 auto f=(const Factory*)e->factory("clap.plugin-factory");assert(f&&f->count(f)>0);
 auto d=f->desc(f,0);printf("%s %s %s\n",d->id,d->name,d->version);
 Host h={{1,2,0},nullptr,"Offline","Local","http://localhost","1",[](const Host*,const char*)->const void*{return nullptr;},noop,noop,noop};
 Inputs in={nullptr,[](const Inputs*)->U{return 0;},[](const Inputs*,U)->const void*{return nullptr;}};
 Outputs out={nullptr,[](const Outputs*,const void*){return true;}};
 for(U sr:{44100,48000,96000,192000})for(U n:{64,128,512}){
  P p=f->create(f,&h,d->id);assert(p&&p->init(p)&&p->activate(p,sr,n,n)&&p->start(p));
  float l[512]={},r[512]={},a[512]={},b[512]={};float *i[]={l,r},*o[]={a,b};
  Audio x={i,nullptr,2,0,0},y={o,nullptr,2,0,0};Process z={0,n,nullptr,&x,&y,1,1,&in,&out};
  double energy=0,peak=0;uint64_t count=0;
  while(z.time<sr){assert(p->process(p,&z)>0);for(auto ch:o)for(U j=0;j<n;j++){double v=ch[j];assert(std::isfinite(v));energy+=v*v;peak=std::max(peak,std::abs(v));count++;}z.time+=n;}
  printf("%u Hz %u frames RMS %.8f peak %.8f\n",sr,n,sqrt(energy/count),peak);assert(peak>1e-5);
  p->stop(p);p->deactivate(p);p->destroy(p);
 }
 e->deinit();dlclose(so);
}
