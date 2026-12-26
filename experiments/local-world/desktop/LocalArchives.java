/** Revision 243 JS5 archive registration for the browser's local pack. */
final class LocalArchives extends vu {
    LocalArchives() { super(0); }

    @Override void ab(vv archive, int index, byte guard) {
        // The seed deliberately contains only part of the disk cache. Treat
        // missing groups as on-demand loads instead of scheduling a background
        // repair of every missing group. The client still checks the disk index
        // and requests and validates required groups through CacheSocket.
        archive.ag = false;
        super.ab(archive, index, guard);
    }
}
