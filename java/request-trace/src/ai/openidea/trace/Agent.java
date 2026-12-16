package ai.openidea.trace;

import java.lang.instrument.ClassFileTransformer;
import java.lang.instrument.Instrumentation;
import java.security.ProtectionDomain;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Label;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;

/** Adds calls to {@link Trace} to the servlet container, the JDBC drivers and the loggers as they load. */
public final class Agent implements ClassFileTransformer {
    private static final String TRACE = "ai/openidea/trace/Trace";
    private static final String[] DRIVERS = {
        "org/postgresql/jdbc/", "com/mysql/cj/jdbc/", "com/mysql/jdbc/", "org/mariadb/jdbc/", "org/h2/jdbc/",
        "com/microsoft/sqlserver/jdbc/", "oracle/jdbc/", "org/sqlite/jdbc", "org/hsqldb/jdbc/", "org/apache/derby/",
    };

    public static void premain(String args, Instrumentation instrumentation) {
        if (Trace.open()) instrumentation.addTransformer(new Agent());
    }

    private enum Kind { REQUEST, PREPARE, SQL, LOG }

    /** What to add to the method, or null. */
    private static Kind kindOf(String owner, String method, String descriptor) {
        boolean chain = owner.equals("org/apache/catalina/core/ApplicationFilterChain") && method.equals("doFilter");
        boolean servlet = (owner.equals("jakarta/servlet/http/HttpServlet") || owner.equals("javax/servlet/http/HttpServlet"))
            && method.equals("service") && descriptor.contains("/ServletRequest;");
        if (chain || servlet) return Kind.REQUEST;
        if (owner.equals("ch/qos/logback/classic/Logger") && method.equals("callAppenders")) return Kind.LOG;
        if (owner.equals("org/apache/logging/log4j/core/config/LoggerConfig") && method.equals("processLogEvent")) return Kind.LOG;
        if (!isDriver(owner)) return null;
        boolean text = descriptor.startsWith("(Ljava/lang/String;");
        if (text && (method.equals("prepareStatement") || method.equals("prepareCall"))) return Kind.PREPARE;
        boolean runs = method.equals("execute") || method.equals("executeQuery") || method.equals("executeUpdate")
            || method.equals("executeLargeUpdate") || method.equals("executeBatch") || method.equals("executeLargeBatch");
        return runs && (text || descriptor.startsWith("()")) ? Kind.SQL : null;
    }

    private static boolean isDriver(String owner) {
        for (String prefix : DRIVERS) if (owner.startsWith(prefix)) return true;
        return false;
    }

    private static boolean wanted(String owner) {
        return owner.equals("org/apache/catalina/core/ApplicationFilterChain") || owner.equals("jakarta/servlet/http/HttpServlet")
            || owner.equals("javax/servlet/http/HttpServlet") || owner.equals("ch/qos/logback/classic/Logger")
            || owner.equals("org/apache/logging/log4j/core/config/LoggerConfig") || isDriver(owner);
    }

    @Override
    public byte[] transform(ClassLoader loader, String name, Class<?> redefined, ProtectionDomain domain, byte[] bytes) {
        if (name == null || loader == null || !wanted(name)) return null;
        try {
            // A loader that can't see this agent's classes would fail on the calls.
            if (Class.forName("ai.openidea.trace.Trace", false, loader) != Trace.class) return null;
            byte[] changed = change(name, bytes);
            if (changed != null && !isDriver(name) && !name.contains("log")) Trace.started();
            return changed;
        } catch (Throwable e) {
            return null; // This class stays as it is; the API works the same.
        }
    }

    static byte[] change(String owner, byte[] bytes) {
        ClassReader reader = new ClassReader(bytes);
        ClassWriter writer = new ClassWriter(reader, ClassWriter.COMPUTE_MAXS);
        boolean[] changed = {false};
        reader.accept(new ClassVisitor(Opcodes.ASM9, writer) {
            @Override
            public MethodVisitor visitMethod(int access, String name, String descriptor, String signature, String[] exceptions) {
                MethodVisitor next = super.visitMethod(access, name, descriptor, signature, exceptions);
                if ((access & (Opcodes.ACC_ABSTRACT | Opcodes.ACC_NATIVE | Opcodes.ACC_STATIC)) != 0) return next;
                Kind kind = kindOf(owner, name, descriptor);
                if (kind == null) return next;
                changed[0] = true;
                return new Method(next, owner, descriptor, kind);
            }
        }, ClassReader.EXPAND_FRAMES);
        return changed[0] ? writer.toByteArray() : null;
    }

    /** `begin` first, `end` before every return, `fail` when it throws. */
    private static final class Method extends MethodVisitor {
        private final String owner;
        private final String descriptor;
        private final Kind kind;
        private final Label start = new Label();
        private final Label end = new Label();

        Method(MethodVisitor next, String owner, String descriptor, Kind kind) {
            super(Opcodes.ASM9, next);
            this.owner = owner;
            this.descriptor = descriptor;
            this.kind = kind;
        }

        private void call(String name, String descriptor) {
            super.visitMethodInsn(Opcodes.INVOKESTATIC, TRACE, name, descriptor, false);
        }

        @Override
        public void visitCode() {
            super.visitCode();
            if (kind == Kind.REQUEST) {
                super.visitVarInsn(Opcodes.ALOAD, 1);
                super.visitVarInsn(Opcodes.ALOAD, 2);
                call("beginRequest", "(Ljava/lang/Object;Ljava/lang/Object;)V");
            } else if (kind == Kind.SQL) {
                super.visitVarInsn(Opcodes.ALOAD, 0);
                if (descriptor.startsWith("()")) super.visitInsn(Opcodes.ACONST_NULL);
                else super.visitVarInsn(Opcodes.ALOAD, 1);
                call("beginSql", "(Ljava/lang/Object;Ljava/lang/String;)V");
            } else if (kind == Kind.LOG) {
                super.visitVarInsn(Opcodes.ALOAD, 1);
                call("log", "(Ljava/lang/Object;)V");
            }
            super.visitLabel(start);
        }

        @Override
        public void visitInsn(int opcode) {
            if (kind == Kind.PREPARE && opcode == Opcodes.ARETURN) {
                super.visitInsn(Opcodes.DUP);
                super.visitVarInsn(Opcodes.ALOAD, 1);
                call("prepared", "(Ljava/lang/Object;Ljava/lang/String;)V");
            } else if (opcode >= Opcodes.IRETURN && opcode <= Opcodes.RETURN) {
                if (kind == Kind.REQUEST) call("endRequest", "()V");
                if (kind == Kind.SQL) call("endSql", "()V");
            }
            super.visitInsn(opcode);
        }

        @Override
        public void visitMaxs(int maxStack, int maxLocals) {
            if (kind == Kind.REQUEST || kind == Kind.SQL) {
                super.visitLabel(end);
                // Last in the table: the method's own handlers come first.
                super.visitTryCatchBlock(start, end, end, null);
                Type[] args = Type.getArgumentTypes(descriptor);
                Object[] locals = new Object[args.length + 1];
                locals[0] = owner;
                for (int i = 0; i < args.length; i++) locals[i + 1] = local(args[i]);
                super.visitFrame(Opcodes.F_NEW, locals.length, locals, 1, new Object[] {"java/lang/Throwable"});
                super.visitInsn(Opcodes.DUP);
                call(kind == Kind.REQUEST ? "failRequest" : "failSql", "(Ljava/lang/Throwable;)V");
                super.visitInsn(Opcodes.ATHROW);
            }
            super.visitMaxs(maxStack, maxLocals);
        }

        private static Object local(Type type) {
            switch (type.getSort()) {
                case Type.LONG: return Opcodes.LONG;
                case Type.DOUBLE: return Opcodes.DOUBLE;
                case Type.FLOAT: return Opcodes.FLOAT;
                case Type.ARRAY:
                case Type.OBJECT: return type.getInternalName();
                default: return Opcodes.INTEGER;
            }
        }
    }
}
