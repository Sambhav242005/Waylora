// FXAA on the display image. Alpha holds pre-dither luminance, so a flat
// pixel only needs five reads. Explicit LOD keeps edge searches derivative-free.
export const fxaa = `
  varying vec2 pos;
  uniform sampler2D image;
  uniform vec2 pixels;
  float luma(vec2 p){return textureLod(image,p,0.).a;}

  // Signed distance to a change in brightness along the edge.
  float endpoint(vec2 origin, vec2 stepUV, float mid, float limit){
    const float offsets[5]=float[5](1.,2.,3.5,5.5,8.);
    for(int i=0;i<5;i++){
      float delta=luma(origin+stepUV*offsets[i])-mid;
      if(abs(delta)>=limit)return sign(delta)*offsets[i];
    }
    return 12.;
  }

  void main(){
    vec4 centre=textureLod(image,pos,0.);
    vec2 dx=vec2(pixels.x,0.),dy=vec2(0.,pixels.y);
    float m=centre.a,n=luma(pos+dy),s=luma(pos-dy),e=luma(pos+dx),w=luma(pos-dx);
    float hi=max(m,max(max(n,s),max(e,w)));
    float span=hi-min(m,min(min(n,s),min(e,w)));
    float threshold=max(.045,.115*hi);
    gl_FragColor=vec4(centre.rgb,1.);
    if(span<=threshold)return;

    float ne=luma(pos+dx+dy),nw=luma(pos-dx+dy),se=luma(pos+dx-dy),sw=luma(pos-dx-dy);
    float across=2.*abs(n+s-2.*m)+abs(ne+se-2.*e)+abs(nw+sw-2.*w);
    float down=2.*abs(e+w-2.*m)+abs(ne+nw-2.*n)+abs(se+sw-2.*s);
    bool horizontal=across>=down;
    vec2 along=horizontal?dx:dy,normal=horizontal?dy:dx;
    float a=horizontal?n:e,b=horizontal?s:w;
    if(abs(b-m)>abs(a-m)){a=b;normal=-normal;}

    // Only blend across a step if the nearer end bends away from this pixel.
    vec2 edge=pos+.5*normal;
    float mid=.5*(a+m),limit=max(.002,.25*abs(a-m));
    float left=endpoint(edge,-along,mid,limit),right=endpoint(edge,along,mid,limit);
    float nearest=abs(left)<abs(right)?left:right;
    float blend=nearest*(m-mid)<0.? .5-abs(nearest)/(abs(left)+abs(right)):0.;

    // Keep a partial contribution from narrow features such as pine needles.
    float average=(2.*(n+s+e+w)+ne+nw+se+sw)/12.;
    float detail=smoothstep(0.,span,abs(m-average));
    // Ease in above the cutoff so subtle surface grain stays sharp as the camera moves.
    blend=max(blend,.62*detail*detail)*smoothstep(threshold,2.*threshold,span);
    gl_FragColor.rgb=textureLod(image,pos+normal*blend,0.).rgb;
  }
`;
