import net.runelite.api.Client;
import static net.runelite.api.hooks.DrawCallbacks.ZBUF_ZONE_FRUSTUM_CHECK;

/** Additional clip planes for the top-level revision 243 scene. */
final class ZoneFrustum {
    private final float[] planes=new float[16];
    private eu scene;
    private Client game;

    void begin(Client game,eu scene,float x,float y,float z,float pitch,float yaw) {
        int scale=game.getScale();
        if (scale<=0 || game.getViewportWidth()<=0 || game.getViewportHeight()<=0 ||
                (client.wd & ZBUF_ZONE_FRUSTUM_CHECK)!=0) return;
        this.game=game;
        this.scene=scene;
        update(x,y,z,pitch,yaw,game.getViewportWidth(),game.getViewportHeight(),scale);
        game.setGpuFlags(client.wd | ZBUF_ZONE_FRUSTUM_CHECK);
    }

    void update(float x,float y,float z,float pitch,float yaw,int width,int height,int scale) {
        float sp=(float)Math.sin(pitch),cp=(float)Math.cos(pitch);
        float sy=(float)Math.sin(yaw),cy=(float)Math.cos(yaw);
        float w=width*.5f/scale,h=height*.5f/scale;
        // Camera depth is dot((-cp*sy,sp,cp*cy), point-camera).
        plane(0,x,y,z,-cp*sy*w+cy,sp*w,cp*cy*w+sy);
        plane(4,x,y,z,-cp*sy*w-cy,sp*w,cp*cy*w-sy);
        plane(8,x,y,z,-cp*sy*h+sp*sy,sp*h+cp,cp*cy*h-sp*cy);
        plane(12,x,y,z,-cp*sy*h-sp*sy,sp*h-cp,cp*cy*h+sp*cy);
    }

    private void plane(int i,float x,float y,float z,float a,float b,float c) {
        planes[i]=a;
        planes[i+1]=b;
        planes[i+2]=c;
        planes[i+3]=-(x*a+y*b+z*c);
    }

    boolean outside(int x0,int y0,int z0,int x1,int y1,int z1) {
        for (int i=0;i<16;i+=4) {
            float a=planes[i],b=planes[i+1],c=planes[i+2];
            if (a*(a<0?x0:x1)+b*(b<0?y0:y1)+c*(c<0?z0:z1)+planes[i+3]<-1f) return true;
        }
        return false;
    }

    boolean visible(int x,int z,int high,int low) {
        if (scene==null) return true;
        rl17 zone=scene.xd[x][z];
        // Animated objects and temporary actors may exceed the static
        // bounds. Leave their picking and visibility to the client.
        if (zone.ej.isEmpty() && zone.su.isEmpty()) {
            int bx=(x*8-scene.ox)*128,bz=(z*8-scene.ox)*128;
            if (outside(bx+zone.gf-128,low-128,bz+zone.ca-128,
                        bx+zone.jn+128,high+128,bz+zone.se+128)) return false;
        }
        // Preserve RuneLite's original visibility test. Disable the
        // callback during the synchronous call to avoid recursion.
        int flags=client.wd;
        game.setGpuFlags(flags & ~ZBUF_ZONE_FRUSTUM_CHECK);
        try { return scene.nt(zone,x,z); }
        finally { game.setGpuFlags(flags); }
    }

    void end() {
        if (scene==null) return;
        game.setGpuFlags(client.wd & ~ZBUF_ZONE_FRUSTUM_CHECK);
        scene=null;
    }
}
