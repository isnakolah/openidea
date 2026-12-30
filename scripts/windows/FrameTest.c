#include <windows.h>
#include <stdio.h>
static int failures, closes, presses;
static int fx,fy,width,height;
static COLORREF pressed;
static int check(const char *name,int ok){
    printf("%s %s\n",ok?"PASS":"FAIL",name);
    failures+=!ok;return ok;
}
static void pump(int ms){
    DWORD end=GetTickCount()+ms;
    MSG m;
    do{
        while(PeekMessage(&m,NULL,0,0,PM_REMOVE)){TranslateMessage(&m); DispatchMessage(&m);}
        Sleep(2);
    }while((int)(end-GetTickCount())>0);
}
static LPARAM coord(HWND w,int column,int x,int y){
    RECT r;GetWindowRect(w,&r);
    return MAKELPARAM(r.right-fx-column*width+x,r.top+fy+y);
}
static COLORREF pixel(HWND w,int col){
    RECT r;GetWindowRect(w,&r);
    HDC dc=GetWindowDC(w);COLORREF c=GetPixel(dc,r.right-r.left-fx-col*width+6,fy+height/2);
    ReleaseDC(w,dc);return c;
}
static void hover(HWND w,int col,int hit){
    SendMessage(w,WM_NCMOUSEMOVE,hit,coord(w,col,width/2,height/2));
}
static void capture(HWND,int);
static LRESULT CALLBACK proc(HWND w,UINT m,WPARAM wp,LPARAM lp){
    if(m==WM_SYSCOMMAND || m==WM_SIZE)printf("msg %x wp=%llx style=%llx\n",m,(unsigned long long)wp,(unsigned long long)GetWindowLongPtr(w,GWL_STYLE));
    if(m==WM_CLOSE){closes++;return 0;}
    if(m==WM_APP){pressed=pixel(w,wp);if(!presses)capture(w,4);presses++;return 0;}
    return DefWindowProc(w,m,wp,lp);
}
typedef struct {HWND w;int col;} Sample;
static DWORD WINAPI sample(void *data){
    Sample s=*(Sample*)data;
    Sleep(35);
    DWORD_PTR reply;
    SendMessageTimeout(s.w,WM_APP,s.col,0,SMTO_ABORTIFHUNG,500,&reply);
    PostMessage(s.w,WM_LBUTTONUP,0,0);
    return 0;
}
static COLORREF click(HWND w,int col,int hit){
    Sample data={w,col};pressed=CLR_INVALID;
    HANDLE t=CreateThread(NULL,0,sample,&data,0,NULL);
    SendMessage(w,WM_NCLBUTTONDOWN,hit,coord(w,col,width/2,height/2));
    WaitForSingleObject(t,1000);CloseHandle(t);pump(65);
    return pressed;
}
static void capture(HWND w,int index){
    if(!getenv("FRAME_TEST_PREVIEW"))return;
    RECT r;GetWindowRect(w,&r);int ww=r.right-r.left,hh=fy+height+1;
    HDC dc=GetWindowDC(w);HDC tmp=CreateCompatibleDC(dc);
    BITMAPINFO bi={0};bi.bmiHeader.biSize=sizeof(BITMAPINFOHEADER);
    bi.bmiHeader.biWidth=ww;bi.bmiHeader.biHeight=-hh;bi.bmiHeader.biPlanes=1;bi.bmiHeader.biBitCount=32;
    void *pixels;HBITMAP bmp=CreateDIBSection(dc,&bi,DIB_RGB_COLORS,&pixels,NULL,0);
    HGDIOBJ old=SelectObject(tmp,bmp);BitBlt(tmp,0,0,ww,hh,dc,0,0,SRCCOPY);GdiFlush();
    FILE* f=fopen("TitleBarTests.bmp",index?"ab":"wb");
    if(!index){
       BITMAPFILEHEADER fh={0};fh.bfType=0x4d42;fh.bfOffBits=sizeof(fh)+sizeof(BITMAPINFOHEADER);
       bi.bmiHeader.biHeight=-hh*5;fh.bfSize=fh.bfOffBits+ww*hh*4*5;
       fwrite(&fh,sizeof(fh),1,f);fwrite(&bi.bmiHeader,sizeof(BITMAPINFOHEADER),1,f);
    }
    fwrite(pixels,4,ww*hh,f);fclose(f);SelectObject(tmp,old);DeleteObject(bmp);DeleteDC(tmp);ReleaseDC(w,dc);
}
int main(int argc,char**argv){
    setbuf(stdout,0);if(argc<2)SetProcessDPIAware();
    printf("DPI aware=%d\n",IsProcessDPIAware());
    WNDCLASS wc={0};wc.lpfnWndProc=proc;wc.hInstance=GetModuleHandle(NULL);
    wc.hCursor=LoadCursor(NULL,IDC_ARROW);wc.hbrBackground=(HBRUSH)(COLOR_WINDOW+1);
    wc.lpszClassName="FrameTest";RegisterClass(&wc);
    HWND w=CreateWindow(wc.lpszClassName,"Wine frame test",WS_OVERLAPPEDWINDOW,90,135,660,320,NULL,NULL,wc.hInstance,NULL);
    if(!w)return 2;
    ShowWindow(w,SW_SHOWNOACTIVATE);UpdateWindow(w);pump(80);
    fx=GetSystemMetrics(SM_CXFRAME);fy=GetSystemMetrics(SM_CYFRAME);
    width=GetSystemMetrics(SM_CXSIZE);height=GetSystemMetrics(SM_CYCAPTION)-1;
    printf("frame %d %d buttons %dx%d\n",fx,fy,width,height);
    int hits[]={0,HTCLOSE,HTMAXBUTTON,HTMINBUTTON};int misses=0;
    for(int col=1;col<=3;col++)for(int x=0;x<width;x++)for(int y=0;y<height;y+=height/4){
        LPARAM pt=coord(w,col,x,y);
        int hit=SendMessage(w,WM_NCHITTEST,0,pt);
        if(hit!=hits[col]){if(misses<3)printf("miss %d %d %d hit=%d\n",col,x,y,hit);misses++;}
    }
    printf("mismatches=%d\n",misses);
    check("button geometry",!misses);
    check("title drag region",SendMessage(w,WM_NCHITTEST,0,coord(w,3,-12,height/2))==HTCAPTION);
    check("right resize region",SendMessage(w,WM_NCHITTEST,0,coord(w,0,fx-1,100))==HTRIGHT);
    RECT tmp; GetWindowRect(w,&tmp);
    check("top left resize",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.left+1,tmp.top+1))==HTTOPLEFT);
    check("bottom right resize",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.right-1,tmp.bottom-1))==HTBOTTOMRIGHT);
    // Check every pixel across each resize strip, including the boundary with the client.
    HDC screen = GetDC(w);
    int grip = MulDiv(8, GetDeviceCaps(screen, LOGPIXELSX), 96);
    ReleaseDC(w,screen);
    int midx=(tmp.left+tmp.right)/2,midy=(tmp.top+tmp.bottom)/2,edgeMisses=0;
    for(int d=0;d<grip;d++) {
        edgeMisses += SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.left+d,midy))!=HTLEFT;
        edgeMisses += SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.right-1-d,midy))!=HTRIGHT;
        edgeMisses += SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(midx,tmp.top+d))!=HTTOP;
        edgeMisses += SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(midx,tmp.bottom-1-d))!=HTBOTTOM;
    }
    printf("grip=%d edge misses=%d\n",grip,edgeMisses);
    check("continuous resize strips",!edgeMisses);
    check("left client boundary",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.left+grip,midy))==HTCLIENT);
    check("right client boundary",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.right-1-grip,midy))==HTCLIENT);
    check("bottom client boundary",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(midx,tmp.bottom-1-grip))==HTCLIENT);
    check("top caption boundary",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(midx,tmp.top+grip))==HTCAPTION);
    check("inset bottom-left",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.left+grip-1,tmp.bottom-grip))==HTBOTTOMLEFT);
    check("inset bottom-right",SendMessage(w,WM_NCHITTEST,0,MAKELPARAM(tmp.right-grip,tmp.bottom-grip))==HTBOTTOMRIGHT);
    RECT old,now;GetWindowRect(w,&old);
    SetWindowPos(w,NULL,0,0,760,410,SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);
    GetWindowRect(w,&now);
    check("resize",now.right-now.left==760&&now.bottom-now.top==410);
    SendMessage(w,WM_NCPAINT,1,0);capture(w,0);
    COLORREF rest=pixel(w,1);printf("rest %06lx\n",rest);
    hover(w,1,HTCLOSE);printf("hover close %06lx\n",pixel(w,1));
    capture(w,1);check("close red",pixel(w,1)==RGB(196,43,28));
    SendMessage(w,WM_NCPAINT,1,0);check("repaint while hovering",pixel(w,1)==RGB(196,43,28));
    hover(w,2,HTMAXBUTTON);
    capture(w,2);check("switch close to max",pixel(w,1)==rest&&pixel(w,2)==RGB(225,225,225));
    hover(w,3,HTMINBUTTON);
    capture(w,3);check("switch max to min",pixel(w,2)==rest&&pixel(w,3)==RGB(225,225,225));
    SendMessage(w,WM_NCMOUSELEAVE,0,0);check("mouse leave",pixel(w,3)==rest);
    hover(w,1,HTCLOSE);pump(145);check("clear after exit",pixel(w,1)==rest);
    SetWindowLongPtr(w,GWL_STYLE,GetWindowLongPtr(w,GWL_STYLE)&~WS_MAXIMIZEBOX);
    hover(w,2,HTMAXBUTTON);check("disabled max stays neutral",pixel(w,2)==rest);
    SendMessage(w,WM_NCMOUSELEAVE,0,0);
    SetWindowLongPtr(w,GWL_STYLE,GetWindowLongPtr(w,GWL_STYLE)|WS_MAXIMIZEBOX);
    EnableMenuItem(GetSystemMenu(w,FALSE),SC_CLOSE,MF_BYCOMMAND|MF_GRAYED);
    hover(w,1,HTCLOSE);check("disabled close stays neutral",pixel(w,1)==rest);
    SendMessage(w,WM_NCMOUSELEAVE,0,0);
    EnableMenuItem(GetSystemMenu(w,FALSE),SC_CLOSE,MF_BYCOMMAND|MF_ENABLED);
    SendMessage(w,WM_NCPAINT,1,0);
    COLORREF c=click(w,1,HTCLOSE);printf("pressed close %06lx\n",c);
    check("pressed close",c==RGB(193,43,28));check("one close request",closes==1);
    c=click(w,2,HTMAXBUTTON);
    check("pressed maximize",c==RGB(211,211,211));check("maximize",IsZoomed(w));
    hover(w,2,HTMAXBUTTON);check("restore hover",pixel(w,2)==RGB(225,225,225));
    click(w,2,HTMAXBUTTON);check("restore",!IsZoomed(w));
    click(w,3,HTMINBUTTON);pump(550);check("minimize",IsIconic(w));
    ShowWindow(w,SW_RESTORE);pump(80);check("restore after minimize",!IsIconic(w));
    SendMessage(w,WM_NCLBUTTONDBLCLK,HTCAPTION,coord(w,3,-15,height/2));pump(45);
    check("double-click maximize",IsZoomed(w));
    SendMessage(w,WM_NCLBUTTONDBLCLK,HTCAPTION,coord(w,3,-15,height/2));pump(45);
    check("double-click restore",!IsZoomed(w));
    int failed=0;
    for(int i=0;i<80;i++){int col=i%3+1;hover(w,col,hits[col]);failed+=pixel(w,col)!=(col==1?RGB(196,43,28):RGB(225,225,225));}
    check("80 consecutive hover transitions",failed==0);
    hover(w,4,HTCAPTION);check("caption clears all buttons",pixel(w,1)==rest&&pixel(w,2)==rest&&pixel(w,3)==rest);
    if (GetSystemMetrics(SM_CMONITORS) == 1) {
        RECT work, fitted;
        SystemParametersInfo(SPI_GETWORKAREA, 0, &work, 0);
        int width = work.right - work.left, height = work.bottom - work.top;
        SetWindowPos(w, NULL, width/4, height/4, width+14, height+92, SWP_NOZORDER | SWP_NOACTIVATE);
        pump(100);
        GetWindowRect(w, &fitted);
        check("oversized window fits work area", EqualRect(&work, &fitted));
        SetWindowPos(w, NULL, 90, 135, 760, 410, SWP_NOZORDER | SWP_NOACTIVATE);
        SetWindowPos(w, NULL, 0, 0, width+14, height+92, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOMOVE);
        pump(100);
        GetWindowRect(w, &fitted);
        check("oversized resize at old origin", EqualRect(&work, &fitted));
    }
    DestroyWindow(w);printf("failures=%d\n",failures);return failures!=0;
}
