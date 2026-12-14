// Rebuild with node scripts/xcode.mjs when adding Swift files or bundled data.
// Only the generated project, shared scheme and artwork are replaced.
// Copy any local Xcode signing customisations before regenerating.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';

const ios = fileURLToPath(new URL('../ios/', import.meta.url));
const project = 'Skyport.xcodeproj';
const app = 'Skyport';
const output = (name, data) => {
  const path = join(ios, name);
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, data);
};

// Match the precise path of public/assets/mark.svg. The source is 64 units
// wide. App icons have an opaque square background and iOS applies the mask.
function icon() {
  const size = 1024;
  const row = 1 + size * 3;
  const raw = Buffer.alloc(row * size);
  const a = [255,120,73], b = [19,21,28];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let ink = 0;
      for (let sy=0; sy<4; sy++) for (let sx=0; sx<4; sx++) {
        const u = Math.abs((x + (sx+.5)/4)/16-32);
        const v = (y + (sy+.5)/4)/16;
        if ((u<=23 && v>=9+33*u/23 && v<=30+12*u/23) ||
            (u<=15 && v>=36+13*u/15 && v<=44+5*u/15)) ink++;
      }
      for (let c=0; c<3; c++) raw[y*row + x*3 + c + 1] = Math.round(a[c] + (b[c]-a[c])*ink/16);
    }
  }
  const word = n => { const bytes = Buffer.alloc(4); bytes.writeUInt32BE(n); return bytes; };
  function chunk(tag, data) {
    const payload = Buffer.concat([Buffer.from(tag), data]);
    return Buffer.concat([word(data.length), payload, word(crc32(payload))]);
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR', Buffer.concat([word(size), word(size), Buffer.from([8,2,0,0,0])])),
    chunk('sRGB',Buffer.from([0])),
    chunk('IDAT',deflateSync(raw,{level:9})),
    chunk('IEND',Buffer.alloc(0))
  ]);
}

const catalog = app + '/Assets.xcassets/';
const asset = (path, value) => output(catalog + path + 'Contents.json',
  JSON.stringify({...value, info:{author:'xcode',version:1}},null,2)+'\n');
asset('',{});
asset('AppIcon.appiconset/',{images:[
  {filename:'Skyport.png',idiom:'universal',platform:'ios',size:'1024x1024'}
]});
asset('LaunchBackground.colorset/',{colors:[{idiom:'universal',color:{
  'color-space':'srgb',components:{red:'0.039',green:'0.055',blue:'0.078',alpha:'1.000'}
}}]});
output(catalog+'AppIcon.appiconset/Skyport.png',icon());

// Path-derived IDs stay stable between runs, even if new sources change order.
const uid = text => createHash('sha256').update('skyport:'+text).digest('hex').slice(0,24).toUpperCase();
const objects = {};
function add(name, isa, props) {
  const id = uid(name);
  if (objects[id]) throw new Error('Duplicate Xcode object '+name);
  objects[id] = {isa,...props};
  return id;
}
const types = {
  '.bin':'file','.png':'image.png','.json':'text.json','.swift':'sourcecode.swift',
  '.plist':'text.plist.xml','.xcassets':'folder.assetcatalog','.xcprivacy':'text.xml'
};
const sources = [], resources = [], frameworks = [];
function reference(path, phase) {
  const type=types[extname(path)];
  const fileRef = add('file:'+path,'PBXFileReference',{lastKnownFileType:type,path,sourceTree:'<group>'});
  if (phase) phase.push(add('build:'+path,'PBXBuildFile',{fileRef}));
  return fileRef;
}
const files = readdirSync(join(ios,app),{withFileTypes:true})
  .filter(entry=>entry.isFile() && !entry.name.startsWith('.') &&
    (entry.name==='Circuit.json' || ['.swift','.png','.bin','.xcprivacy'].includes(extname(entry.name))))
  .map(entry=>entry.name).sort();
const inputs = ['marina.json','missions.json'];
for (const name of inputs) JSON.parse(readFileSync(join(ios,'../public/data',name),'utf8'));
for (const name of ['Circuit.json','Marina.bin','DL01.bin','WindowLights.png','Boulevard.png','Tide.png']) {
  if (!files.includes(name)) throw new Error('Missing '+name+'. Run node scripts/bake.mjs first.');
}
const group = (name, children, path) => add('group:'+name,'PBXGroup',
  {name, children, sourceTree:'<group>', ...(path ? {path} : {})});
const sourceGroup = group('Skyport',[
  ...files.map(path=>reference(path,extname(path)==='.swift'?sources:resources)),
  reference('Info.plist'),reference('Assets.xcassets',resources)
],app);
const sharedGroup = group('Shared game data',inputs.map(path=>reference(path,resources)),'../public/data');
const sdkGroup = group('Frameworks',[
  'ARKit','SceneKit','GameController','SwiftUI','UIKit'
].map(name=>{
  const path = 'System/Library/Frameworks/'+name+'.framework';
  const fileRef = add('sdk:'+name,'PBXFileReference',{
    lastKnownFileType:'wrapper.framework',name:basename(path),path,sourceTree:'SDKROOT'
  });
  frameworks.push(add('link:'+name,'PBXBuildFile',{fileRef}));
  return fileRef;
}));
const productReference = add('product','PBXFileReference',{
  explicitFileType:'wrapper.application',includeInIndex:0,path:'Skyport.app',sourceTree:'BUILT_PRODUCTS_DIR'
});
const productRefGroup = group('Products',[productReference]);
const mainGroup = add('main','PBXGroup',{
  children:[sourceGroup,sharedGroup,sdkGroup,productRefGroup],sourceTree:'<group>'
});
function config(scope, settings, debug={}, release={}) {
  const buildConfigurations = ['Debug','Release'].map(name=>add(scope+':'+name,'XCBuildConfiguration',{
    name,buildSettings:{...settings,...(name==='Debug'?debug:release)}
  }));
  return add('configs:'+scope,'XCConfigurationList',{
    buildConfigurations, defaultConfigurationIsVisible:0, defaultConfigurationName:'Release'
  });
}
const projectConfig = config('project',{
  CLANG_ENABLE_MODULES:'YES',CLANG_ENABLE_OBJC_ARC:'YES',ALWAYS_SEARCH_USER_PATHS:'NO',
  IPHONEOS_DEPLOYMENT_TARGET:'17.0', SDKROOT:'iphoneos',SWIFT_VERSION:'5.0',
  ENABLE_USER_SCRIPT_SANDBOXING:'YES', GCC_C_LANGUAGE_STANDARD:'gnu17',GCC_NO_COMMON_BLOCKS:'YES'
},{
  DEBUG_INFORMATION_FORMAT:'dwarf',ONLY_ACTIVE_ARCH:'YES',ENABLE_TESTABILITY:'YES',
  SWIFT_OPTIMIZATION_LEVEL:'-Onone',SWIFT_ACTIVE_COMPILATION_CONDITIONS:'DEBUG $(inherited)'
},{
  DEBUG_INFORMATION_FORMAT:'dwarf-with-dsym',SWIFT_COMPILATION_MODE:'wholemodule',
  SWIFT_OPTIMIZATION_LEVEL:'-O',VALIDATE_PRODUCT:'YES',ENABLE_NS_ASSERTIONS:'NO'
});
const appConfig = config('target',{
  PRODUCT_NAME:'$(TARGET_NAME)',PRODUCT_BUNDLE_IDENTIFIER:'com.brainhack27.skyport',
  MARKETING_VERSION:'1.0',CURRENT_PROJECT_VERSION:'1',CODE_SIGN_STYLE:'Automatic',
  GENERATE_INFOPLIST_FILE:'NO',INFOPLIST_FILE:'Skyport/Info.plist',
  ASSETCATALOG_COMPILER_APPICON_NAME:'AppIcon',
  SUPPORTED_PLATFORMS:'iphoneos iphonesimulator',TARGETED_DEVICE_FAMILY:'1',
  SUPPORTS_MACCATALYST:'NO',SUPPORTS_MAC_DESIGNED_FOR_IPHONE_IPAD:'NO',
  LD_RUNPATH_SEARCH_PATHS:['$(inherited)','@executable_path/Frameworks']
});
const phase = (name, files) => add('phase:'+name,'PBX'+name+'BuildPhase',{
  buildActionMask:2147483647,files,runOnlyForDeploymentPostprocessing:0
});
const target = add('app','PBXNativeTarget',{
  buildConfigurationList:appConfig,buildPhases:[
    phase('Sources',sources),phase('Frameworks',frameworks),phase('Resources',resources)
  ],buildRules:[],dependencies:[],name:app,productName:app,productReference,
  productType:'com.apple.product-type.application'
});
const rootObject = add('project','PBXProject',{
  attributes:{
    BuildIndependentTargetsInParallel:'YES',
    LastUpgradeCheck:'1600',
    TargetAttributes:{[target]:{CreatedOnToolsVersion:'16.0',ProvisioningStyle:'Automatic'}}
  },
  buildConfigurationList:projectConfig,compatibilityVersion:'Xcode 14.0',
  developmentRegion:'en',hasScannedForEncodings:0,knownRegions:['en','Base'],
  mainGroup,productRefGroup,projectDirPath:'',projectRoot:'',targets:[target]
});

function encode(value, indent='') {
  if (Array.isArray(value)) return '('+value.map(x=>encode(x)).join(', ')+')';
  if (typeof value==='object') {
    const lines = Object.entries(value).map(([k,v])=>indent+'\t'+k+' = '+encode(v,indent+'\t')+';');
    return lines.length?'{\n'+lines.join('\n')+'\n'+indent+'}':'{}';
  }
  return /^[a-zA-Z0-9_]+$/.test(value)?String(value):JSON.stringify(value);
}
const pbx = {archiveVersion:1,classes:{},objectVersion:56,objects,rootObject};
output(project+'/project.pbxproj','// !$*UTF8*$!\n'+encode(pbx)+'\n');

const buildRef = '<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="'+target+
  '" BuildableName="Skyport.app" BlueprintName="Skyport" ReferencedContainer="container:Skyport.xcodeproj"/>';
const scheme = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<Scheme LastUpgradeVersion="1600" version="1.7">',
  '  <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES">',
  '    <BuildActionEntries>',
  '      <BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES">',
  '        '+buildRef,
  '      </BuildActionEntry>',
  '    </BuildActionEntries>',
  '  </BuildAction>',
  '  <TestAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv="YES">',
  '    <Testables/>',
  '    <MacroExpansion>'+buildRef+'</MacroExpansion>',
  '  </TestAction>',
  '  <LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugDocumentVersioning="YES" debugServiceExtension="internal" allowLocationSimulation="NO">',
  '    <BuildableProductRunnable runnableDebuggingMode="0">'+buildRef+'</BuildableProductRunnable>',
  '  </LaunchAction>',
  '  <ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES">',
  '    <BuildableProductRunnable runnableDebuggingMode="0">'+buildRef+'</BuildableProductRunnable>',
  '  </ProfileAction>',
  '  <AnalyzeAction buildConfiguration="Debug"/>',
  '  <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/>',
  '</Scheme>'
].join('\n')+'\n';
output(project+'/xcshareddata/xcschemes/Skyport.xcscheme',scheme);
console.log('Skyport.xcodeproj ready with '+sources.length+' Swift sources and '+resources.length+' resources.');
