#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <sys/stat.h>
#import <unistd.h>
#import <errno.h>
static NSString * const BundleID=@"site.huynhhao.codex.dashboard";
static BOOL inTrash(NSURL *u){return [u.pathComponents containsObject:@".Trash"]||[u.pathComponents containsObject:@".Trashes"];}
static BOOL validApp(NSURL *u){
 struct stat st;
 return u.isFileURL&&lstat(u.path.fileSystemRepresentation,&st)==0&&S_ISDIR(st.st_mode)&&[u.pathExtension isEqualToString:@"app"]&&[[NSBundle bundleWithURL:u].bundleIdentifier isEqualToString:BundleID];}
static BOOL save(NSURL *url,NSString *state){
 NSError *err=nil;NSData *bookmark=[url bookmarkDataWithOptions:NSURLBookmarkCreationMinimalBookmark includingResourceValuesForKeys:nil relativeToURL:nil error:&err];if(!bookmark)return NO;
 NSDictionary *record=@{@"bookmark":[bookmark base64EncodedStringWithOptions:0],@"original":url.path};
 NSData *data=[NSJSONSerialization dataWithJSONObject:record options:0 error:&err];
 if(![data writeToFile:state options:NSDataWritingAtomic error:&err])return NO;chmod(state.fileSystemRepresentation,0600);return YES;
}
int main(int argc,const char *argv[]){@autoreleasepool{
 if(argc<3)return 2;NSString *mode=@(argv[1]),*state=@(argv[2]);NSError *err=nil;
 if([mode isEqual:@"register"]){if(argc!=4)return 2;NSURL *u=[NSURL fileURLWithPath:@(argv[3])];if(!validApp(u)||inTrash(u))return 3;return save(u,state)?0:4;}
 struct stat st;if(lstat(state.fileSystemRepresentation,&st)!=0||!S_ISREG(st.st_mode)||st.st_uid!=getuid()||st.st_size>65536)return 5;
 NSData *raw=[NSData dataWithContentsOfFile:state];
 if(!raw.length||raw.length>65536)return 6;
 NSDictionary *record=[NSJSONSerialization JSONObjectWithData:raw options:0 error:&err];
 if(![record isKindOfClass:NSDictionary.class])return 6;
 if(![record[@"bookmark"] isKindOfClass:NSString.class]||![record[@"original"] isKindOfClass:NSString.class])return 6;
 NSData *data=[[NSData alloc]initWithBase64EncodedString:record[@"bookmark"] options:0];if(!data.length)return 6;BOOL stale=NO;
 NSURL *u=[NSURL URLByResolvingBookmarkData:data options:NSURLBookmarkResolutionWithoutUI|NSURLBookmarkResolutionWithoutMounting relativeToURL:nil bookmarkDataIsStale:&stale error:&err];
 if(!u||!validApp(u))return 7;
 BOOL trashed=inTrash(u);
 if([mode isEqual:@"inspect"]){NSData *out=[NSJSONSerialization dataWithJSONObject:@{@"path":u.path,@"trashed":@(trashed)} options:0 error:NULL];puts([[NSString alloc]initWithData:out encoding:NSUTF8StringEncoding].UTF8String);return 0;}
 if(![mode isEqual:@"check"]&&![mode isEqual:@"recover"])return 2;
 if(!trashed){if(stale||![u.path isEqual:record[@"original"]])save(u,state);return 0;}
 if(![record[@"original"] isAbsolutePath])return 8;
 NSURL *destination=[NSURL fileURLWithPath:record[@"original"]];if(inTrash(destination)||![destination.pathExtension isEqual:@"app"])return 8;
 if(lstat(destination.path.fileSystemRepresentation,&st)==0){
  // An updater/new install may have replaced the old file. Never overwrite it.
  return validApp(destination)&&save(destination,state)?0:9;
 }
 if(errno!=ENOENT)return 9;
 if(![[NSFileManager defaultManager]moveItemAtURL:u toURL:destination error:&err])return 10;
 if(!save(destination,state))return 11;
 if([mode isEqual:@"recover"])return 0;
 NSWorkspaceOpenConfiguration *config=[NSWorkspaceOpenConfiguration configuration];config.arguments=@[@"--uninstall"];config.activates=YES;config.createsNewApplicationInstance=YES;
 __block BOOL done=NO;__block int result=0;
 [[NSWorkspace sharedWorkspace]openApplicationAtURL:destination configuration:config completionHandler:^(NSRunningApplication *app,NSError *error){result=(error||!app)?12:0;done=YES;}];
 NSDate *deadline=[NSDate dateWithTimeIntervalSinceNow:15];while(!done&&[deadline timeIntervalSinceNow]>0)[[NSRunLoop currentRunLoop]runUntilDate:[NSDate dateWithTimeIntervalSinceNow:.05]];
 return done?result:13;
}}
