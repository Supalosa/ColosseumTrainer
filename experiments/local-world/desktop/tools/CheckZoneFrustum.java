import java.util.Random;

/** Compare the Java zone test to projection of all eight corners. */
final class CheckZoneFrustum {
    public static void main(String[] args) {
        ZoneFrustum test=new ZoneFrustum();
        Random random=new Random(243);
        int rejected=0;
        for (int i=0;i<20000;i++) {
            int width=320+random.nextInt(1800),height=260+random.nextInt(900),scale=128+random.nextInt(1000);
            float x=random.nextFloat()*13312,y=-random.nextFloat()*4000,z=random.nextFloat()*13312;
            float pitch=random.nextFloat()*1.58f,yaw=random.nextFloat()*6.29f;
            int left=random.nextInt(23)*1024-5120,right=left+1024+random.nextInt(1024);
            int top=-random.nextInt(2000),bottom=random.nextInt(400);
            int near=random.nextInt(23)*1024-5120,far=near+1024+random.nextInt(1024);
            test.update(x,y,z,pitch,yaw,width,height,scale);
            int mask=15;
            for (int j=0;j<8;j++) {
                double dx=((j&1)==0?left:right)-x,dy=((j&2)==0?top:bottom)-y,dz=((j&4)==0?near:far)-z;
                double u=dx*Math.cos(yaw)+dz*Math.sin(yaw);
                double f=dz*Math.cos(yaw)-dx*Math.sin(yaw);
                double v=dy*Math.cos(pitch)-f*Math.sin(pitch);
                double depth=dy*Math.sin(pitch)+f*Math.cos(pitch);
                double w=width*depth/(2*scale),h=height*depth/(2*scale);
                mask&=(u < -w?1:0)|(u > w?2:0)|(v < -h?4:0)|(v > h?8:0);
            }
            if (test.outside(left,top,near,right,bottom,far)) {
                if (mask==0) throw new AssertionError("Visible zone rejected at "+i);
                rejected++;
            }
        }
        if (rejected<5000) throw new AssertionError("Ineffective zone test");
        System.out.println("20000 projected boxes checked, "+rejected+" offscreen");
    }
}
